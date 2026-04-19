# Pi5 Support — Plan

## Context

Currently Anthias Player supports only Raspberry Pi 4. Pi5 board arrives end of week. Need to:
- Auto-detect Pi model during provisioning
- Build Pi5-compatible viewer image
- Deploy correct images + compose based on hardware

## Key Findings

| Component | Pi4 | Pi5 | Action |
|-----------|-----|-----|--------|
| server/celery/nginx/ws/redis | arm64 `debian:bookworm` | Same arm64 | **No changes** — same images work |
| viewer | armhf 32-bit, custom Qt5, libraspberrypi0 | Needs arm64, system Qt5, no libraspberrypi | **New Dockerfile** |
| `/dev/vchiq` | Exists (VideoCore) | Does NOT exist | **Remove from Pi5 compose** |
| VLC video decode | OMX hardware (32-bit) | V4L2 stateless (arm64) | **Different VLC options** |
| `lib/device_helper.py` | Returns `'pi4'` | Returns `'pi5'` | Already works |
| `media_player.py` | VLCMediaPlayer | Falls through to FFMPEGMediaPlayer | **Fix: add pi5 to VLC list** |
| CEC (`/dev/cec0`) | Works | Should work same way | Test on hardware |

## Files to Change

### 1. Provisioning — detect Pi model
**File:** `anthias-fleet-manager/players/provision.py`

After SSH connect (step 1, line ~238), add Pi model detection:
```python
# Detect Pi model
out, _, _ = _ssh_run(ssh, 'cat /proc/device-tree/model', timeout=10, check=False)
model = out.strip()
if 'Pi 5' in model or 'CM5' in model:
    device_type = 'pi5'
else:
    device_type = 'pi4'  # fallback
```

Update `_render_compose()` to accept `device_type` and pick the correct template:
- `docker-compose-player-pi4.yml` (rename existing)
- `docker-compose-player-pi5.yml` (new)

Pass `device_type` through the provisioning steps.

### 2. Compose template for Pi5
**File:** `anthias-fleet-manager/provision/templates/docker-compose-player-pi5.yml`

Differences from Pi4 template:
- **viewer image**: `anthias-viewer:latest-pi5-64` (NOT `latest-pi4-64`)
- **No `/dev/vchiq`** device mounts (server, celery)
- **`DEVICE_TYPE=pi5`** in environment
- viewer: remove `QT_QPA_EGLFS_FORCE888=1` (Pi4 GPU-specific)

All other images stay `latest-pi4-64` (they're arm64, work on both).

### 3. Viewer Dockerfile for Pi5
**File:** `Antias Play/docker/Dockerfile.viewer-pi5`

Strategy: arm64 native image with system Qt5 from Debian packages.

```dockerfile
# Stage 1: Build ScreenlyWebview natively on arm64
FROM debian:bookworm AS webview-builder
RUN apt-get update && apt-get install -y \
    build-essential qtbase5-dev qtwebengine5-dev ...
COPY webview/ /webview/
RUN cd /webview && qmake && make -j$(nproc)

# Stage 2: Runtime
FROM debian:bookworm
RUN apt-get update && apt-get install -y \
    vlc ffmpeg python3-pip \
    libqt5webenginewidgets5 \
    cec-utils v4l-utils ...
COPY --from=webview-builder ...
ENV QT_QPA_PLATFORM=linuxfb
```

Key differences from Pi4 viewer:
- Base: `debian:bookworm` arm64 (NOT `balenalib/raspberrypi3-debian` armhf)
- Qt5: system Debian packages (NOT custom SDK tarball)
- No `libraspberrypi0`
- VLC: arm64 native
- ScreenlyWebview: built against system Qt5

### 4. GitHub Actions — add Pi5 viewer build
**File:** `Antias Play/.github/workflows/build.yml`

Add new job `build-viewer-pi5`:
- Platform: `linux/arm64`
- Dockerfile: `docker/Dockerfile.viewer-pi5`
- Tags: `latest-pi5-64`, `v$VERSION-pi5-64`, `$SHA-pi5-64`

Update `release` job `needs` to include `build-viewer-pi5`.

### 5. media_player.py — enable VLC for Pi5
**File:** `Antias Play/viewer/media_player.py`

Line 140 — add `'pi5'` to VLC device list:
```python
if get_device_type() in ['pi1', 'pi2', 'pi3', 'pi4', 'pi5']:
    cls.INSTANCE = VLCMediaPlayer()
```

Optional: VLC V4L2 codec hint for Pi5 hardware decode:
```python
def __get_options(self):
    opts = [f'--alsa-audio-device={self.get_alsa_audio_device()}']
    if get_device_type() == 'pi5':
        opts.append('--codec=avcodec,v4l2_codec_m2m')
    return opts
```

### 6. start_viewer.sh — Pi5 compatibility
**File:** `Antias Play/bin/start_viewer.sh`

Already safe (uses `-f` flags). Only potential issue: `echo 0 > /sys/fs/cgroup/memory/memory.swappiness` — wrap in `|| true`.

## Execution Order

1. **Dockerfile.viewer-pi5** + **GitHub Actions** update (longest lead time — cross-compile build)
2. **Compose template** for Pi5
3. **Provisioning** changes (detect model, pick template)
4. **media_player.py** fix (add pi5 to VLC)
5. **Push + test** GitHub Actions build
6. **Hardware testing** when Pi5 arrives

## Verification

**Before Pi5 arrives:**
- GitHub Actions builds all images successfully (including new viewer-pi5)
- Provisioning with mock Pi5 model string → correct compose template selected

**When Pi5 arrives:**
1. Flash Raspberry Pi OS Bookworm 64-bit
2. Provision from FM → Pi5 detected → correct compose + images
3. All containers start, viewer displays content
4. Video playback works (VLC + V4L2), check CPU usage
5. CEC works, audio works, screenshot API works
