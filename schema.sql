-- QMS Worker D1 schema（精简版，对应原 QMS 核心数据模型）

CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_type TEXT NOT NULL,
  name TEXT NOT NULL,
  user_id TEXT DEFAULT '',
  username TEXT DEFAULT '',
  base_url TEXT DEFAULT '',
  app_id TEXT DEFAULT '',
  auth_type TEXT DEFAULT '',
  authorized INTEGER DEFAULT 0,
  token_failed_reason TEXT DEFAULT '',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_paths (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_type TEXT NOT NULL,
  account_id INTEGER NOT NULL,
  base_cid TEXT DEFAULT '',
  local_path TEXT DEFAULT '',
  remote_path TEXT DEFAULT '',
  enable_cron INTEGER DEFAULT 0,
  custom_config INTEGER DEFAULT 0,
  local_proxy INTEGER DEFAULT 0,
  strm_base_url TEXT DEFAULT '',
  cron TEXT DEFAULT '',
  min_video_size INTEGER DEFAULT 0,
  video_ext_arr TEXT DEFAULT '[]',
  meta_ext_arr TEXT DEFAULT '[]',
  exclude_name_arr TEXT DEFAULT '[]',
  exclude_name_regex_arr TEXT DEFAULT '[]',
  upload_meta INTEGER DEFAULT -1,
  download_meta INTEGER DEFAULT -1,
  delete_dir INTEGER DEFAULT 0,
  add_path INTEGER DEFAULT 0,
  check_meta_mtime INTEGER DEFAULT 0,
  directory_upload_enabled INTEGER DEFAULT 0,
  is_running INTEGER DEFAULT 0,
  last_sync_at INTEGER DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS scrape_paths (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_type TEXT NOT NULL,
  account_id INTEGER NOT NULL,
  media_type TEXT DEFAULT 'movie',
  source_path TEXT DEFAULT '',
  source_path_id TEXT DEFAULT '',
  dest_path TEXT DEFAULT '',
  dest_path_id TEXT DEFAULT '',
  scrape_type TEXT DEFAULT '',
  rename_type TEXT DEFAULT '',
  enable_category INTEGER DEFAULT 0,
  folder_name_template TEXT DEFAULT '',
  file_name_template TEXT DEFAULT '',
  delete_keyword TEXT DEFAULT '[]',
  min_video_file_size INTEGER DEFAULT 0,
  video_ext_list TEXT DEFAULT '[]',
  enable_ai TEXT DEFAULT '',
  ai_prompt TEXT DEFAULT '',
  exclude_no_image_actor INTEGER DEFAULT 0,
  force_delete_source_path INTEGER DEFAULT 0,
  enable_cron INTEGER DEFAULT 0,
  cron_expression TEXT DEFAULT '',
  max_threads INTEGER DEFAULT 1,
  is_running INTEGER DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sync_path_id INTEGER DEFAULT 0,
  created_at INTEGER NOT NULL,
  finish_at INTEGER,
  status INTEGER DEFAULT 0,
  sub_status INTEGER DEFAULT 0,
  total INTEGER DEFAULT 0,
  new_strm INTEGER DEFAULT 0,
  new_meta INTEGER DEFAULT 0,
  new_upload INTEGER DEFAULT 0,
  local_path TEXT DEFAULT '',
  remote_path TEXT DEFAULT '',
  fail_reason TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS scrape_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT DEFAULT 'movie',
  path TEXT DEFAULT '',
  file_name TEXT DEFAULT '',
  media_name TEXT DEFAULT '',
  original_name TEXT DEFAULT '',
  year INTEGER DEFAULT 0,
  tmdb_id TEXT DEFAULT '',
  season_number INTEGER DEFAULT 0,
  episode_number INTEGER DEFAULT 0,
  status TEXT DEFAULT 'scanned',
  failed_reason TEXT DEFAULT '',
  source_type TEXT DEFAULT '',
  rename_type TEXT DEFAULT '',
  scrape_type TEXT DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sync_records_path ON sync_records(sync_path_id);
CREATE INDEX IF NOT EXISTS idx_scrape_records_status ON scrape_records(status);
