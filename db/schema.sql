CREATE TABLE IF NOT EXISTS lc_agents (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(64) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  display_name VARCHAR(64) NOT NULL,
  role ENUM('owner','admin','agent') NOT NULL DEFAULT 'agent',
  status ENUM('online','away','offline') NOT NULL DEFAULT 'online',
  max_concurrent_chats INT UNSIGNED NOT NULL DEFAULT 10,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  avatar_url VARCHAR(512) NOT NULL DEFAULT '',
  show_avatar TINYINT(1) NOT NULL DEFAULT 1,
  im_identities_json JSON NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lc_sites (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  site_key VARCHAR(48) NOT NULL UNIQUE,
  name VARCHAR(80) NOT NULL,
  site_secret_enc TEXT NOT NULL,
  allowed_origins TEXT NOT NULL,
  context_webhook_url VARCHAR(512) NOT NULL DEFAULT '',
  widget_config_json JSON NULL,
  business_hours_json JSON NULL,
  routing_mode ENUM('manual','round_robin','least_busy') NOT NULL DEFAULT 'manual',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lc_agent_sites (
  agent_id BIGINT UNSIGNED NOT NULL,
  site_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (agent_id, site_id),
  CONSTRAINT fk_as_agent FOREIGN KEY (agent_id) REFERENCES lc_agents(id) ON DELETE CASCADE,
  CONSTRAINT fk_as_site FOREIGN KEY (site_id) REFERENCES lc_sites(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lc_channels (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  provider ENUM('dingtalk','wecom','telegram','feishu','slack') NOT NULL,
  receive_mode ENUM('stream','polling','webhook','outbound_only') NOT NULL DEFAULT 'stream',
  config_enc TEXT NOT NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  runtime_status ENUM('online','connecting','offline','error') NOT NULL DEFAULT 'offline',
  last_error VARCHAR(500) NOT NULL DEFAULT '',
  last_heartbeat_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lc_site_channels (
  site_id BIGINT UNSIGNED NOT NULL,
  channel_id BIGINT UNSIGNED NOT NULL,
  notify_on_new TINYINT(1) NOT NULL DEFAULT 1,
  unread_timeout_sec INT UNSIGNED NOT NULL DEFAULT 30,
  extra_config_json JSON NULL,
  PRIMARY KEY (site_id, channel_id),
  CONSTRAINT fk_sc_site FOREIGN KEY (site_id) REFERENCES lc_sites(id) ON DELETE CASCADE,
  CONSTRAINT fk_sc_channel FOREIGN KEY (channel_id) REFERENCES lc_channels(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lc_visitors (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  site_id BIGINT UNSIGNED NOT NULL,
  visitor_token VARCHAR(96) NOT NULL,
  external_user_id VARCHAR(128) NULL,
  name VARCHAR(80) NOT NULL DEFAULT '访客',
  email VARCHAR(128) NOT NULL DEFAULT '',
  phone VARCHAR(48) NOT NULL DEFAULT '',
  avatar VARCHAR(512) NOT NULL DEFAULT '',
  meta_json JSON NULL,
  note VARCHAR(1000) NOT NULL DEFAULT '',
  last_page_url VARCHAR(512) NOT NULL DEFAULT '',
  is_banned TINYINT(1) NOT NULL DEFAULT 0,
  last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_site_token (site_id, visitor_token),
  KEY idx_site_ext_user (site_id, external_user_id),
  CONSTRAINT fk_visitor_site FOREIGN KEY (site_id) REFERENCES lc_sites(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lc_conversations (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  ticket_no VARCHAR(40) NOT NULL UNIQUE,
  site_id BIGINT UNSIGNED NOT NULL,
  visitor_id BIGINT UNSIGNED NOT NULL,
  status ENUM('queued','active','resolved','offline','bot') NOT NULL DEFAULT 'queued',
  assigned_agent_id BIGINT UNSIGNED NULL,
  assigned_at DATETIME NULL,
  unread_agent_count INT UNSIGNED NOT NULL DEFAULT 0,
  unread_visitor_count INT UNSIGNED NOT NULL DEFAULT 0,
  last_message_preview VARCHAR(240) NOT NULL DEFAULT '',
  last_message_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  first_response_at DATETIME NULL,
  resolved_at DATETIME NULL,
  csat_score TINYINT UNSIGNED NULL,
  csat_comment VARCHAR(500) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_conv_desk (status, last_message_at DESC),
  KEY idx_conv_site (site_id, status, last_message_at DESC),
  KEY idx_conv_visitor (visitor_id, status),
  CONSTRAINT fk_conv_site FOREIGN KEY (site_id) REFERENCES lc_sites(id) ON DELETE CASCADE,
  CONSTRAINT fk_conv_visitor FOREIGN KEY (visitor_id) REFERENCES lc_visitors(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lc_conversation_bindings (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  conversation_id BIGINT UNSIGNED NOT NULL,
  channel_id BIGINT UNSIGNED NOT NULL,
  external_chat_id VARCHAR(191) NOT NULL,
  external_thread_id VARCHAR(191) NOT NULL DEFAULT '',
  external_msg_id VARCHAR(191) NOT NULL DEFAULT '',
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_binding_target (channel_id, external_chat_id, external_thread_id),
  KEY idx_binding_conv (conversation_id),
  KEY idx_binding_msg (channel_id, external_msg_id),
  CONSTRAINT fk_bind_conv FOREIGN KEY (conversation_id) REFERENCES lc_conversations(id) ON DELETE CASCADE,
  CONSTRAINT fk_bind_chan FOREIGN KEY (channel_id) REFERENCES lc_channels(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lc_conversation_participants (
  conversation_id BIGINT UNSIGNED NOT NULL,
  agent_id BIGINT UNSIGNED NOT NULL,
  invited_by_agent_id BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (conversation_id, agent_id),
  KEY idx_cp_agent (agent_id, conversation_id),
  CONSTRAINT fk_cp_conv FOREIGN KEY (conversation_id) REFERENCES lc_conversations(id) ON DELETE CASCADE,
  CONSTRAINT fk_cp_agent FOREIGN KEY (agent_id) REFERENCES lc_agents(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lc_messages (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  conversation_id BIGINT UNSIGNED NOT NULL,
  sender_type ENUM('visitor','agent','system','bot') NOT NULL,
  sender_id VARCHAR(64) NOT NULL DEFAULT '',
  sender_name VARCHAR(80) NOT NULL DEFAULT '',
  is_internal_note TINYINT(1) NOT NULL DEFAULT 0,
  msg_type ENUM('text','image','file','system') NOT NULL DEFAULT 'text',
  content TEXT NOT NULL,
  attachments_json JSON NULL,
  source ENUM('web','desk','dingtalk','wecom','telegram','feishu','slack') NOT NULL DEFAULT 'web',
  external_msg_id VARCHAR(191) NULL,
  edited_at DATETIME NULL,
  recalled_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_msg_conv (conversation_id, id),
  UNIQUE KEY uq_msg_ext (source, external_msg_id),
  CONSTRAINT fk_msg_conv FOREIGN KEY (conversation_id) REFERENCES lc_conversations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lc_tags (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(40) NOT NULL UNIQUE,
  color VARCHAR(20) NOT NULL DEFAULT '#3b82f6',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lc_conversation_tags (
  conversation_id BIGINT UNSIGNED NOT NULL,
  tag_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (conversation_id, tag_id),
  CONSTRAINT fk_ct_conv FOREIGN KEY (conversation_id) REFERENCES lc_conversations(id) ON DELETE CASCADE,
  CONSTRAINT fk_ct_tag FOREIGN KEY (tag_id) REFERENCES lc_tags(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lc_canned_responses (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  site_id BIGINT UNSIGNED NULL,
  shortcut VARCHAR(40) NOT NULL,
  title VARCHAR(80) NOT NULL,
  content TEXT NOT NULL,
  category VARCHAR(40) NOT NULL DEFAULT '通用',
  sort_order INT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_canned_site (site_id, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lc_visitor_sessions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  site_id BIGINT UNSIGNED NOT NULL,
  visitor_id BIGINT UNSIGNED NOT NULL,
  session_key VARCHAR(64) NOT NULL,
  page_url VARCHAR(512) NOT NULL DEFAULT '',
  page_title VARCHAR(200) NOT NULL DEFAULT '',
  referrer VARCHAR(512) NOT NULL DEFAULT '',
  device VARCHAR(24) NOT NULL DEFAULT '',
  browser VARCHAR(48) NOT NULL DEFAULT '',
  os VARCHAR(48) NOT NULL DEFAULT '',
  ip VARCHAR(64) NOT NULL DEFAULT '',
  typing_text VARCHAR(500) NOT NULL DEFAULT '',
  typing_at DATETIME NULL,
  started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_site_session (site_id, session_key),
  KEY idx_vs_site_seen (site_id, last_seen_at),
  KEY idx_vs_visitor (visitor_id),
  CONSTRAINT fk_vs_site FOREIGN KEY (site_id) REFERENCES lc_sites(id) ON DELETE CASCADE,
  CONSTRAINT fk_vs_visitor FOREIGN KEY (visitor_id) REFERENCES lc_visitors(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lc_visitor_pageviews (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  site_id BIGINT UNSIGNED NOT NULL,
  visitor_id BIGINT UNSIGNED NOT NULL,
  session_key VARCHAR(64) NOT NULL DEFAULT '',
  page_url VARCHAR(512) NOT NULL,
  page_title VARCHAR(200) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_pv_visitor (visitor_id, id),
  KEY idx_pv_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lc_triggers (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  site_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(120) NOT NULL DEFAULT '',
  event_type ENUM('load','page','exit') NOT NULL DEFAULT 'load',
  delay_sec INT NOT NULL DEFAULT 3,
  page_match VARCHAR(255) NOT NULL DEFAULT '',
  message VARCHAR(1000) NOT NULL,
  agent_name VARCHAR(64) NOT NULL DEFAULT '',
  auto_open TINYINT(1) NOT NULL DEFAULT 0,
  once_per_visitor TINYINT(1) NOT NULL DEFAULT 1,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  sort_order INT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_trig_site (site_id, enabled, sort_order),
  CONSTRAINT fk_trig_site FOREIGN KEY (site_id) REFERENCES lc_sites(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lc_trigger_fires (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  trigger_id BIGINT UNSIGNED NOT NULL,
  visitor_id BIGINT UNSIGNED NOT NULL,
  fire_key VARCHAR(64) NOT NULL,
  fired_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_trig_fire (trigger_id, fire_key),
  KEY idx_tf_visitor (visitor_id),
  CONSTRAINT fk_tf_trigger FOREIGN KEY (trigger_id) REFERENCES lc_triggers(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lc_tickets (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  ticket_no VARCHAR(40) NOT NULL UNIQUE,
  conversation_id BIGINT UNSIGNED NOT NULL,
  site_id BIGINT UNSIGNED NOT NULL,
  visitor_id BIGINT UNSIGNED NOT NULL,
  subject VARCHAR(200) NOT NULL DEFAULT '',
  content TEXT NOT NULL,
  contact_name VARCHAR(80) NOT NULL DEFAULT '',
  contact_email VARCHAR(128) NOT NULL DEFAULT '',
  contact_phone VARCHAR(48) NOT NULL DEFAULT '',
  status ENUM('open','processing','resolved','closed') NOT NULL DEFAULT 'open',
  priority ENUM('low','normal','high') NOT NULL DEFAULT 'normal',
  source ENUM('offline','desk','channel') NOT NULL DEFAULT 'offline',
  assigned_agent_id BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  resolved_at DATETIME NULL,
  last_reply_at DATETIME NULL,
  UNIQUE KEY uq_ticket_conv (conversation_id),
  KEY idx_ticket_site_status (site_id, status, created_at DESC),
  KEY idx_ticket_assignee (assigned_agent_id, status),
  CONSTRAINT fk_ticket_conv FOREIGN KEY (conversation_id) REFERENCES lc_conversations(id) ON DELETE CASCADE,
  CONSTRAINT fk_ticket_site FOREIGN KEY (site_id) REFERENCES lc_sites(id) ON DELETE CASCADE,
  CONSTRAINT fk_ticket_visitor FOREIGN KEY (visitor_id) REFERENCES lc_visitors(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lc_ticket_notes (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  ticket_id BIGINT UNSIGNED NOT NULL,
  agent_id BIGINT UNSIGNED NULL,
  agent_name VARCHAR(64) NOT NULL DEFAULT '',
  content TEXT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_tn_ticket (ticket_id, id),
  CONSTRAINT fk_tn_ticket FOREIGN KEY (ticket_id) REFERENCES lc_tickets(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lc_products (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  site_id BIGINT UNSIGNED NULL,
  sku VARCHAR(64) NOT NULL DEFAULT '',
  title VARCHAR(160) NOT NULL,
  description VARCHAR(400) NOT NULL DEFAULT '',
  price DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  original_price DECIMAL(12,2) NULL,
  currency VARCHAR(12) NOT NULL DEFAULT 'CNY',
  image_url VARCHAR(512) NOT NULL DEFAULT '',
  image_ratio VARCHAR(16) NOT NULL DEFAULT '',
  product_url VARCHAR(512) NOT NULL DEFAULT '',
  cta_label VARCHAR(40) NOT NULL DEFAULT '立即查看',
  sort_order INT NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_prod_site (site_id, is_active, sort_order),
  CONSTRAINT fk_prod_site FOREIGN KEY (site_id) REFERENCES lc_sites(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lc_sales_goals (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  site_id BIGINT UNSIGNED NOT NULL,
  visitor_id BIGINT UNSIGNED NOT NULL,
  conversation_id BIGINT UNSIGNED NULL,
  assigned_agent_id BIGINT UNSIGNED NULL,
  goal_name VARCHAR(80) NOT NULL DEFAULT 'purchase',
  order_id VARCHAR(80) NOT NULL DEFAULT '',
  amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  currency VARCHAR(12) NOT NULL DEFAULT 'CNY',
  meta_json JSON NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_sg_site_created (site_id, created_at),
  KEY idx_sg_agent (assigned_agent_id, created_at),
  KEY idx_sg_visitor (visitor_id, id),
  CONSTRAINT fk_sg_site FOREIGN KEY (site_id) REFERENCES lc_sites(id) ON DELETE CASCADE,
  CONSTRAINT fk_sg_visitor FOREIGN KEY (visitor_id) REFERENCES lc_visitors(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lc_kb_entries (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  site_id BIGINT UNSIGNED NOT NULL,
  question VARCHAR(255) NOT NULL,
  answer TEXT NOT NULL,
  keywords VARCHAR(500) NOT NULL DEFAULT '',
  category VARCHAR(40) NOT NULL DEFAULT '通用',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  sort_order INT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_kb_site (site_id, is_active, sort_order, id),
  CONSTRAINT fk_kb_site FOREIGN KEY (site_id) REFERENCES lc_sites(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lc_site_ai_configs (
  site_id BIGINT UNSIGNED NOT NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 0,
  base_url VARCHAR(512) NOT NULL DEFAULT '',
  model VARCHAR(128) NOT NULL DEFAULT '',
  api_key_enc TEXT NULL,
  system_prompt TEXT NULL,
  timeout_sec INT UNSIGNED NOT NULL DEFAULT 20,
  daily_limit_per_ip INT UNSIGNED NOT NULL DEFAULT 50,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (site_id),
  CONSTRAINT fk_ai_site FOREIGN KEY (site_id) REFERENCES lc_sites(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lc_site_ai_ip_usage (
  site_id BIGINT UNSIGNED NOT NULL,
  ip VARCHAR(64) NOT NULL,
  stat_date DATE NOT NULL,
  used_count INT UNSIGNED NOT NULL DEFAULT 0,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (site_id, ip, stat_date),
  KEY idx_ai_ip_usage_date (stat_date),
  CONSTRAINT fk_ai_ip_usage_site FOREIGN KEY (site_id) REFERENCES lc_sites(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
