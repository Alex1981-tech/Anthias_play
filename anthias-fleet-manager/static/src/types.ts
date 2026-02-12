export interface Group {
  id: string
  name: string
  color: string
  description: string
  created_at: string
}

export interface Player {
  id: string
  name: string
  url: string
  username: string
  group: Group | null
  group_detail?: Group | null
  is_online: boolean
  last_seen: string | null
  last_status: Record<string, any>
  created_at: string
}

export interface PlayerInfo {
  viewlog: string
  loadavg: number
  free_space: string
  display_power: string | null
  up_to_date: boolean
  anthias_version?: string
  device_model?: string
  uptime?: { days: number; hours: number }
  memory?: { total: number; used: number; free: number; available: number }
  ip_addresses?: string[]
  mac_address?: string
}

export interface MediaFile {
  id: string
  name: string
  file: string | null
  source_url: string | null
  thumbnail_url: string | null
  thumbnail_file_url: string | null
  file_type: 'image' | 'video' | 'web' | 'other'
  file_size: number
  processing_status: 'ready' | 'processing' | 'failed'
  url: string
  created_at: string
}

export interface PlayerAsset {
  asset_id: string
  name: string
  uri: string
  start_date: string
  end_date: string
  duration: number
  mimetype: string
  is_enabled: number | boolean
  nocache: number | boolean
  play_order: number
  skip_asset_check: number | boolean
  is_active: boolean
  is_processing: boolean
}

export interface PlaybackLogEntry {
  id: number
  player: string
  player_name: string
  asset_id: string
  asset_name: string
  mimetype: string
  event: 'started' | 'stopped'
  timestamp: string
}

export interface PlaybackLogResponse {
  results: PlaybackLogEntry[]
  total: number
  page: number
  page_size: number
  tracking_info: Record<string, { name: string; tracking_since: string | null }>
}

export interface DeployTask {
  id: string
  name: string
  asset_data: Record<string, any>
  target_players: string[]
  status: 'pending' | 'running' | 'completed' | 'failed'
  progress: Record<string, { status: string; name: string; error?: string }>
  created_at: string
}
