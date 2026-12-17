export const contactProfilesSchema=`
  ALTER TABLE messenger_contacts
    ADD COLUMN nickname TEXT CHECK (char_length(nickname) BETWEEN 1 AND 60),
    ADD COLUMN nickname_version INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN profile_avatar TEXT,
    ADD COLUMN profile_checked BIGINT,
    ADD COLUMN profile_failures INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN profile_error TEXT,
    ADD COLUMN profile_label TEXT GENERATED ALWAYS AS (
      COALESCE(NULLIF(btrim(nickname),''),NULLIF(btrim(display_name),''),
        'Khách · '||upper(left(md5(channel_id||':'||sender_id),6)))
    ) STORED;
  INSERT INTO messenger_contacts(channel_id,sender_id,last_inbound)
    SELECT channel_id,sender_id,MAX(created) FROM inbox_messages
    WHERE sender_id ~ '^[0-9]{1,40}$' GROUP BY channel_id,sender_id
    ON CONFLICT(channel_id,sender_id) DO NOTHING;
  UPDATE messenger_contacts SET profile_refresh_at=0;
  CREATE INDEX contacts_due ON messenger_contacts(profile_refresh_at,last_inbound DESC);
  CREATE TRIGGER snailchat_contact_profile AFTER UPDATE OF nickname,display_name,profile_avatar ON messenger_contacts
    FOR EACH ROW WHEN (OLD.nickname IS DISTINCT FROM NEW.nickname OR OLD.display_name IS DISTINCT FROM NEW.display_name
      OR OLD.profile_avatar IS DISTINCT FROM NEW.profile_avatar)
    EXECUTE FUNCTION notify_snailchat_page_activity();
`;
