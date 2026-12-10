/** Public stream metadata only. Never add WHIP/RTMPS/input credentials to this projection. */
export const PUBLIC_LIVE_STREAM_COLUMNS = [
  'allow_collab_requests','auction_reveal_mode','auto_end_reason','blocked_countries','break_characters','break_force_visible','break_mode','break_slot_count','break_slot_prefix','break_slot_price','break_teams','break_wheel_ends_at','break_wheel_last_winner_label','break_wheel_last_winner_username','break_wheel_spinning','break_wheel_started_at','break_wheel_target_slot','category','cf_playback_hls','cf_video_uid','chat_slow_mode_sec','created_at','creator_tier','current_bid','current_bidder_id','current_item','current_tcg_number','current_tcg_set','default_starting_bid','default_timer_sec','ended_at','ends_at','flex_extended_until','id','inactivity_auto_end_after','inactivity_warning_at','is_active','is_demo','is_private','item_description','item_image_url','ko_accepts_requests','ko_active','ko_destinations','ko_message','ko_started_at','last_activity_at','last_activity_type','last_host_confirmed_at','last_promoted_at','listing_type','max_collab_count','min_bid_increment','minutes_credited','mode','pause_message','pause_started_at','pause_until','pinned_card','promotion_active_until','free_promotion_until','promotion_min_amount','promotion_score','promotions_enabled','quantity','quantity_remaining','quick_start_enabled','quick_start_quantity','quick_start_remaining','recurrence','recurrence_parent_id','recurrence_until','round_number','scheduled_for','seller_id','shipping_method','shipping_price','shipping_service_tier','ships_internationally','snipe_extends','snipe_price','started_at','starting_bid','status','stream_soft_reminder_at','stream_type','sudden_death_active','sudden_death_enabled','sudden_death_max_triggers','sudden_death_seconds_added','sudden_death_triggers_used','tcg_tags','thumbnail_url','title','total_promoted_amount','video_filter','voice_trigger_enabled','voice_trigger_phrase','winner_id','winner_username','winning_bid',
].join(',');

export const PRIVATE_STREAM_CREDENTIAL_KEYS = ['cf_live_input_id', 'cf_rtmps_url', 'cf_stream_key', 'cf_whip_url'] as const;
export const PRIVATE_STREAM_CREDENTIAL_COLUMNS = PRIVATE_STREAM_CREDENTIAL_KEYS.join(',');

/** Defence in depth; database owner RLS remains the authority, never an admin UI flag. */
export async function readOwnerStreamCredentials<T>(
  viewerId: string | null | undefined,
  sellerId: string | null | undefined,
  read: () => Promise<T>,
  isCurrent: () => boolean = () => true,
): Promise<T | null> {
  if (!viewerId || !sellerId || viewerId !== sellerId || !isCurrent()) return null;
  const result = await read();
  return isCurrent() ? result : null;
}

export function stripPublishingCredentials(row: Record<string, unknown>) {
  const safe = { ...row };
  for (const key of PRIVATE_STREAM_CREDENTIAL_KEYS) delete safe[key];
  return safe;
}

/** Realtime public rows must never replace or introduce owner-only publishing credentials. */
export function mergePublicStreamUpdate(previous: any, next: any) {
  const merged = { ...(previous ?? {}), ...stripPublishingCredentials(next ?? {}) };
  for (const key of PRIVATE_STREAM_CREDENTIAL_KEYS) {
    if (previous && Object.prototype.hasOwnProperty.call(previous, key)) merged[key] = previous[key];
    else delete merged[key];
  }
  return merged;
}
