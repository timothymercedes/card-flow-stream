-- Switch off editing without removing a record: the website keeps showing the last published content.
revoke execute on function public.site_content_save_draft(uuid, jsonb), public.site_content_reset_draft(uuid), public.site_content_publish(uuid, jsonb, text, integer), public.site_content_restore(uuid, integer) from service_role;
