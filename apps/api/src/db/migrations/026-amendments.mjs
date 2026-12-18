export const amendmentSchema=`
ALTER TABLE channels ADD COLUMN IF NOT EXISTS amendment_settings jsonb NOT NULL DEFAULT '{}';
CREATE TABLE IF NOT EXISTS order_amendments(
 channel_id text NOT NULL REFERENCES channels(id) ON DELETE CASCADE, token text NOT NULL,
 sender_id text NOT NULL, kind text NOT NULL, code text NOT NULL, version text NOT NULL,
 before_items jsonb NOT NULL, items jsonb NOT NULL, before_total bigint NOT NULL, total bigint NOT NULL,
 state text NOT NULL, author text NOT NULL, created bigint NOT NULL, expires bigint NOT NULL,
 applied bigint, message text NOT NULL, PRIMARY KEY(channel_id,token));
CREATE UNIQUE INDEX IF NOT EXISTS one_open_amendment ON order_amendments(channel_id,kind,code)
 WHERE state IN ('shop','customer');
CREATE INDEX IF NOT EXISTS amendments_recent ON order_amendments(channel_id,created DESC);
`;
