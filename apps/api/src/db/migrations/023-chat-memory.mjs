export const chatMemorySchema=`
  ALTER TABLE channels ADD COLUMN memory_days INTEGER NOT NULL DEFAULT 15 CHECK(memory_days IN (0,10,15)),
    ADD COLUMN memory_staff BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN memory_preferences BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN memory_delivery BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN memory_since BIGINT NOT NULL DEFAULT 0;
  ALTER TABLE messenger_contacts ADD COLUMN memory_since BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN memory_note TEXT, ADD COLUMN memory_note_at BIGINT,
    ADD COLUMN memory_revision INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE conversation_memories (
    shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    channel_id TEXT NOT NULL, sender_id TEXT NOT NULL,
    summary TEXT, summarized_at BIGINT, expires BIGINT NOT NULL,
    due BIGINT, attempts INTEGER NOT NULL DEFAULT 0, revision INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(shop_id,channel_id,sender_id),
    FOREIGN KEY(shop_id,channel_id) REFERENCES channels(shop_id,id) ON DELETE CASCADE,
    FOREIGN KEY(channel_id,sender_id) REFERENCES messenger_contacts(channel_id,sender_id) ON DELETE CASCADE
  );
  CREATE INDEX memory_jobs ON conversation_memories(due) WHERE due IS NOT NULL;
  CREATE INDEX memory_expiry ON conversation_memories(expires);
  CREATE INDEX chat_note_cleanup ON messenger_contacts(memory_note_at) WHERE memory_note IS NOT NULL;
`;
