import logging

import requests
from django.conf import settings
from requests.adapters import HTTPAdapter
from requests.exceptions import ConnectionError, HTTPError, RetryError, Timeout
from urllib3.util.retry import Retry

logger = logging.getLogger(__name__)


class PlayerConnectionError(Exception):
    """Raised when a player cannot be reached."""
    pass


def _build_session():
    """Build a requests.Session with retry/backoff on 5xx and 429."""
    session = requests.Session()
    retry = Retry(
        total=3,
        backoff_factor=0.5,
        status_forcelist=[429, 500, 502, 503, 504],
        allowed_methods=['GET', 'POST', 'PATCH', 'DELETE'],
    )
    adapter = HTTPAdapter(max_retries=retry, pool_connections=10, pool_maxsize=10)
    session.mount('http://', adapter)
    session.mount('https://', adapter)
    return session


# Module-level shared session for connection pooling across requests.
_session = _build_session()


class AnthiasAPIClient:
    """Client for communicating with an Anthias player's HTTP API v2."""

    def __init__(self, player):
        self.player = player
        self.base_url = player.get_api_url()
        self.timeout = getattr(settings, 'PLAYER_REQUEST_TIMEOUT', 10)

        self.auth = None
        if player.username:
            self.auth = (player.username, player.get_password())

    def _request(self, method, endpoint, **kwargs):
        """
        Make an HTTP request to the player's API.

        Uses a shared session with connection pooling and automatic
        retry with exponential backoff on 5xx/429.
        """
        url = f'{self.base_url}{endpoint}'
        kwargs.setdefault('timeout', self.timeout)
        if self.auth:
            kwargs.setdefault('auth', self.auth)

        try:
            response = _session.request(method, url, **kwargs)
            response.raise_for_status()
            return response
        except ConnectionError as exc:
            logger.warning(
                'Connection error for player %s (%s): %s',
                self.player.name, url, exc,
            )
            raise PlayerConnectionError(
                f'Cannot connect to player {self.player.name} at {url}'
            ) from exc
        except Timeout as exc:
            logger.warning(
                'Timeout for player %s (%s): %s',
                self.player.name, url, exc,
            )
            raise PlayerConnectionError(
                f'Request to player {self.player.name} at {url} timed out'
            ) from exc
        except RetryError as exc:
            logger.warning(
                'Max retries exceeded for player %s (%s): %s',
                self.player.name, url, exc,
            )
            raise PlayerConnectionError(
                f'Player {self.player.name} at {url} returned repeated errors'
            ) from exc
        except HTTPError as exc:
            logger.warning(
                'HTTP error from player %s (%s): %s',
                self.player.name, url, exc,
            )
            raise PlayerConnectionError(
                f'Player {self.player.name} at {url} returned {exc.response.status_code}'
            ) from exc

    def get_info(self):
        """GET /api/v2/info - Retrieve player information."""
        response = self._request('GET', '/api/v2/info')
        return response.json()

    def get_assets(self):
        """GET /api/v2/assets - Retrieve the list of assets on the player."""
        response = self._request('GET', '/api/v2/assets')
        return response.json()

    def get_device_settings(self):
        """GET /api/v2/device_settings - Retrieve device settings."""
        response = self._request('GET', '/api/v2/device_settings')
        return response.json()

    def create_asset(self, data):
        """POST /api/v2/assets - Create a new asset on the player."""
        response = self._request('POST', '/api/v2/assets', json=data)
        return response.json()

    def update_asset(self, asset_id, data):
        """PATCH /api/v2/assets/{asset_id} - Update an existing asset."""
        response = self._request('PATCH', f'/api/v2/assets/{asset_id}', json=data)
        return response.json()

    def delete_asset(self, asset_id):
        """DELETE /api/v2/assets/{asset_id} - Delete an asset from the player."""
        self._request('DELETE', f'/api/v2/assets/{asset_id}')

    def upload_file(self, file_obj):
        """POST /api/v2/file_asset - Upload a file to the player (multipart)."""
        files = {'file_upload': file_obj}
        response = self._request('POST', '/api/v2/file_asset', files=files)
        return response.json()

    def reboot(self):
        """POST /api/v2/reboot - Reboot the player."""
        self._request('POST', '/api/v2/reboot')

    def shutdown(self):
        """POST /api/v2/shutdown - Shut down the player."""
        self._request('POST', '/api/v2/shutdown')

    def create_backup(self):
        """POST /api/v2/backup - Create a backup of the player's data."""
        response = self._request('POST', '/api/v2/backup')
        return response.text

    def set_playlist_order(self, ids_str):
        """POST /api/v2/assets/order - Set the playlist order."""
        self._request('POST', '/api/v2/assets/order', data={'ids': ids_str})

    def get_viewlog(self, since=None):
        """GET /api/v2/viewlog - Retrieve playback history from the player."""
        params = {}
        if since:
            params['since'] = since
        response = self._request('GET', '/api/v2/viewlog', params=params)
        return response.json()

    def get_screenshot(self):
        """GET /api/v2/screenshot - Capture and retrieve a screenshot."""
        response = self._request('GET', '/api/v2/screenshot', timeout=15)
        return response.content

    def control_asset(self, command):
        """GET /api/v2/assets/control/<command> - Control playback (next/previous)."""
        response = self._request('GET', f'/api/v2/assets/control/{command}')
        return response.text

