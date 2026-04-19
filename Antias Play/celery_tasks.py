import json
import logging
from datetime import datetime, timedelta
from os import getenv, path

import django
import sh
from celery import Celery
from tenacity import Retrying, stop_after_attempt, wait_fixed

try:
    django.setup()

    # Place imports that uses Django in this block.

    from lib import diagnostics
    from lib.utils import (
        connect_to_redis,
        is_balena_app,
        reboot_via_balena_supervisor,
        shutdown_via_balena_supervisor,
    )
except Exception:
    pass


__author__ = 'Screenly, Inc'
__copyright__ = 'Copyright 2012-2024, Screenly, Inc'
__license__ = 'Dual License: GPLv2 and Commercial License'


CELERY_RESULT_BACKEND = getenv(
    'CELERY_RESULT_BACKEND', 'redis://localhost:6379/0'
)
CELERY_BROKER_URL = getenv('CELERY_BROKER_URL', 'redis://localhost:6379/0')
CELERY_TASK_RESULT_EXPIRES = timedelta(hours=6)

r = connect_to_redis()
celery = Celery(
    'Anthias Celery Worker',
    backend=CELERY_RESULT_BACKEND,
    broker=CELERY_BROKER_URL,
    result_expires=CELERY_TASK_RESULT_EXPIRES,
)


@celery.on_after_configure.connect
def setup_periodic_tasks(sender, **kwargs):
    # Calls cleanup() every hour.
    sender.add_periodic_task(3600, cleanup.s(), name='cleanup')
    sender.add_periodic_task(
        60 * 5, get_display_power.s(), name='display_power'
    )
    sender.add_periodic_task(
        60, enforce_display_schedule.s(), name='display_schedule'
    )


@celery.task(time_limit=30)
def get_display_power():
    r.set('display_power', diagnostics.get_display_power())
    r.expire('display_power', 3600)


@celery.task
def cleanup():
    sh.find(
        path.join(getenv('HOME'), 'screenly_assets'),
        '-name',
        '*.tmp',
        '-delete',
    )


@celery.task
def reboot_anthias():
    """
    Background task to reboot Anthias
    """
    if is_balena_app():
        for attempt in Retrying(
            stop=stop_after_attempt(5),
            wait=wait_fixed(1),
        ):
            with attempt:
                reboot_via_balena_supervisor()
    else:
        r.publish('hostcmd', 'reboot')


@celery.task
def shutdown_anthias():
    """
    Background task to shutdown Anthias
    """
    if is_balena_app():
        for attempt in Retrying(
            stop=stop_after_attempt(5),
            wait=wait_fixed(1),
        ):
            with attempt:
                shutdown_via_balena_supervisor()
    else:
        r.publish('hostcmd', 'shutdown')


@celery.task(time_limit=30)
def enforce_display_schedule():
    """
    Monitors TV power state and enforces display schedule.

    During scheduled ON hours:
      1. Check CEC status — if TV is off, send CEC wake (idempotent, safe every 60s)
      2. If CEC unavailable (cold boot, PoE etc.) — send IR power ONCE
         (IR is a toggle, so we use Redis flag 'ir_wake_sent' to prevent repeated sends)
      3. When CEC becomes available again, clear the IR flag

    During scheduled OFF hours:
      - Send CEC standby (if available)
    """
    from settings import settings as app_settings
    import requests

    try:
        app_settings.load()
        raw = app_settings.get('display_power_schedule', '')
        if not raw:
            return

        schedule = json.loads(raw)
        if not isinstance(schedule, dict) or not schedule.get('enabled'):
            return

        days = schedule.get('days', {})
        now = datetime.now()
        day_key = str(now.isoweekday())  # 1=Mon .. 7=Sun
        day_cfg = days.get(day_key)

        if day_cfg is None:
            desired_on = False
        else:
            on_time = day_cfg.get('on', '00:00')
            off_time = day_cfg.get('off', '23:59')
            current_time = now.strftime('%H:%M')

            if on_time <= off_time:
                desired_on = on_time <= current_time < off_time
            else:
                desired_on = current_time >= on_time or current_time < off_time

        # Get CEC status (don't send commands yet — just check)
        cec_available = False
        tv_on = False
        try:
            resp = requests.get(
                'http://anthias-server:8080/api/v2/cec/status',
                timeout=10,
            )
            if resp.status_code == 200:
                data = resp.json()
                cec_available = data.get('cec_available', False)
                tv_on = data.get('tv_on', False)
        except Exception as e:
            logging.warning('Display schedule: CEC status check failed: %s', e)

        # If CEC became available, clear the IR flag (CEC can take over now)
        if cec_available:
            if r.get('ir_wake_sent'):
                r.delete('ir_wake_sent')
                logging.info('Display schedule: CEC available again, cleared IR flag')

        if desired_on:
            # --- TV should be ON ---
            if cec_available:
                if not tv_on:
                    # TV is off — wake via CEC (idempotent, safe every 60s)
                    try:
                        resp = requests.post(
                            'http://anthias-server:8080/api/v2/cec/wake',
                            timeout=15,
                        )
                        logging.info('Display schedule: CEC wake sent (tv was off)')
                    except Exception as e:
                        logging.warning('Display schedule: CEC wake failed: %s', e)
            else:
                # CEC unavailable — cold boot scenario, try IR ONCE
                ir_already_sent = r.get('ir_wake_sent')
                if not ir_already_sent:
                    ir_enabled = app_settings.get('ir_enabled', False)
                    ir_protocol = app_settings.get('ir_protocol', '')
                    ir_scancode = app_settings.get('ir_power_scancode', '')
                    if ir_enabled and ir_protocol and ir_scancode:
                        try:
                            resp = requests.post(
                                'http://anthias-server:8080/api/v2/ir/test',
                                json={'protocol': ir_protocol, 'scancode': ir_scancode},
                                timeout=10,
                            )
                            if resp.status_code == 200 and resp.json().get('success'):
                                # Set flag with 1h TTL — IR won't be sent again
                                # until CEC appears (clears flag) or TTL expires
                                r.set('ir_wake_sent', '1', ex=3600)
                                logging.info(
                                    'Display schedule: IR wake sent %s:%s (CEC unavailable)',
                                    ir_protocol, ir_scancode,
                                )
                        except Exception as e:
                            logging.warning('Display schedule: IR API call failed: %s', e)
        else:
            # --- TV should be OFF ---
            if cec_available and tv_on:
                try:
                    requests.post(
                        'http://anthias-server:8080/api/v2/cec/standby',
                        timeout=15,
                    )
                    logging.info('Display schedule: CEC standby sent (day=%s, time=%s)', day_key, now.strftime('%H:%M'))
                except Exception as e:
                    logging.warning('Display schedule: CEC standby failed: %s', e)

    except (json.JSONDecodeError, TypeError, KeyError) as e:
        logging.warning('Display schedule error: %s', e)
    except Exception as e:
        import traceback
        logging.error('Display schedule unexpected error: %s\n%s', e, traceback.format_exc())
