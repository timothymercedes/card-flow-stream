# Private-call follower notice (candidate, NOT applied)
Private Flex rooms and private chat video calls must not send the follower "is live" notice (it shows the room title).
`schema.sql` adds one condition to `notify_followers_on_live`; public shows are unchanged. `rollback.sql` restores the live step.
Run `bash run.sh` (throwaway local Postgres; never contacts the shared database). Needs separate owner approval to apply.
