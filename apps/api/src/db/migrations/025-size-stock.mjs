// One persistent balance per Page/SKU. Removing an Excel source never resets it.
export const stockSchema=`
ALTER TABLE catalog_products ADD COLUMN IF NOT EXISTS size_stock jsonb;
ALTER TABLE catalog_products ADD COLUMN IF NOT EXISTS stock_revision bigint;
CREATE TABLE IF NOT EXISTS inventory_balances(
 channel_id text REFERENCES channels(id) ON DELETE CASCADE,sku text,counts jsonb NOT NULL,
 revision bigint NOT NULL DEFAULT 1,PRIMARY KEY(channel_id,sku));
CREATE TABLE IF NOT EXISTS inventory_allocations(
 channel_id text,code text,sku text,size text,quantity int NOT NULL CHECK(quantity>0),
 phase text NOT NULL CHECK(phase IN ('held','sold','released')),
 PRIMARY KEY(channel_id,code,sku),
 FOREIGN KEY(channel_id,sku) REFERENCES inventory_balances(channel_id,sku) ON DELETE CASCADE);
CREATE OR REPLACE FUNCTION inventory_catalog_sync() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 SELECT counts,revision INTO NEW.size_stock,NEW.stock_revision FROM inventory_balances
 WHERE channel_id=NEW.channel_id AND sku=NEW.sku;
 IF NEW.size_stock IS NOT NULL THEN
  NEW.in_stock:=EXISTS(SELECT 1 FROM jsonb_each_text(NEW.size_stock) WHERE value::int>0);
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS inventory_catalog ON catalog_products;
CREATE TRIGGER inventory_catalog BEFORE INSERT OR UPDATE ON catalog_products FOR EACH ROW EXECUTE FUNCTION inventory_catalog_sync();
CREATE OR REPLACE FUNCTION inventory_refresh() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 UPDATE catalog_products SET size_stock=NEW.counts WHERE channel_id=NEW.channel_id AND sku=NEW.sku;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS inventory_refresh_trigger ON inventory_balances;
CREATE TRIGGER inventory_refresh_trigger AFTER INSERT OR UPDATE ON inventory_balances FOR EACH ROW EXECUTE FUNCTION inventory_refresh();

CREATE OR REPLACE FUNCTION inventory_move() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE line jsonb; sizes jsonb; k text; units int; balance int; allocation inventory_allocations%ROWTYPE; target text;
BEGIN
 IF TG_OP='UPDATE' AND OLD.status=NEW.status THEN RETURN NEW; END IF;
 IF NEW.status IN ('cancelled','rejected') THEN
  FOR allocation IN SELECT * FROM inventory_allocations WHERE channel_id=NEW.channel_id AND code=NEW.code
   AND phase=CASE WHEN TG_TABLE_NAME='shop_orders' THEN 'sold' ELSE 'held' END ORDER BY sku FOR UPDATE LOOP
   PERFORM 1 FROM catalog_products WHERE channel_id=NEW.channel_id AND sku=allocation.sku FOR UPDATE;
   UPDATE inventory_balances SET counts=jsonb_set(counts,ARRAY[allocation.size],to_jsonb((counts->>allocation.size)::int+allocation.quantity)),revision=revision+1
    WHERE channel_id=NEW.channel_id AND sku=allocation.sku AND counts ? allocation.size;
   IF NOT FOUND THEN RAISE EXCEPTION 'inventory size missing'; END IF;
   UPDATE inventory_allocations SET phase='released' WHERE channel_id=NEW.channel_id AND code=NEW.code AND sku=allocation.sku;
  END LOOP;
  RETURN NEW;
 END IF;
 IF TG_TABLE_NAME='shop_orders' THEN
  IF TG_OP='UPDATE' THEN
   IF OLD.status='cancelled' AND EXISTS(SELECT 1 FROM inventory_allocations WHERE channel_id=NEW.channel_id AND code=NEW.code)
   THEN RAISE EXCEPTION 'cannot reopen released order'; END IF;
   RETURN NEW;
  END IF;
  target:='sold';
 ELSE
  IF NEW.status NOT IN ('pending','verified') THEN RETURN NEW; END IF;
  target:='held';
 END IF;
 FOR line IN SELECT value FROM jsonb_array_elements(CASE WHEN jsonb_array_length(NEW.items)>0 THEN NEW.items
  ELSE jsonb_build_array(jsonb_build_object('sku',NEW.sku,'quantity',NEW.quantity)) END) ORDER BY value->>'sku' LOOP
  units:=(line->>'quantity')::int;
  k:=upper(replace(coalesce(line->>'size',''),' ',''));
  SELECT * INTO allocation FROM inventory_allocations WHERE channel_id=NEW.channel_id AND code=NEW.code AND sku=line->>'sku' FOR UPDATE;
  IF FOUND THEN
   IF allocation.phase<>'held' OR allocation.quantity<>units OR (k<>'' AND k<>allocation.size)
    OR (target='held' AND TG_OP='INSERT') THEN RAISE EXCEPTION 'invalid allocation'; END IF;
   IF target='sold' THEN
    IF NOT EXISTS(SELECT 1 FROM order_verifications WHERE channel_id=NEW.channel_id AND code=NEW.code AND sender_id=NEW.sender_id AND status='verified')
     THEN RAISE EXCEPTION 'invalid inventory reservation'; END IF;
    UPDATE inventory_allocations SET phase='sold' WHERE channel_id=NEW.channel_id AND code=NEW.code AND sku=allocation.sku;
   END IF;
   CONTINUE;
  END IF;
  PERFORM 1 FROM catalog_products WHERE channel_id=NEW.channel_id AND sku=line->>'sku' FOR UPDATE;
  SELECT counts INTO sizes FROM inventory_balances WHERE channel_id=NEW.channel_id AND sku=line->>'sku' FOR UPDATE;
  IF NOT FOUND THEN CONTINUE; END IF;
  IF k='' AND (SELECT count(*) FROM jsonb_object_keys(sizes))=1 THEN SELECT jsonb_object_keys(sizes) INTO k; END IF;
  balance:=(sizes->>k)::int;
  IF units IS NULL OR units<1 OR balance IS NULL OR balance<units THEN RAISE EXCEPTION 'insufficient size stock'; END IF;
  INSERT INTO inventory_allocations VALUES(NEW.channel_id,NEW.code,line->>'sku',k,units,target);
  UPDATE inventory_balances SET counts=jsonb_set(counts,ARRAY[k],to_jsonb(balance-units)),revision=revision+1
   WHERE channel_id=NEW.channel_id AND sku=line->>'sku';
 END LOOP;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS inventory_orders ON shop_orders;
CREATE TRIGGER inventory_orders AFTER INSERT OR UPDATE OF status ON shop_orders FOR EACH ROW EXECUTE FUNCTION inventory_move();
DROP TRIGGER IF EXISTS inventory_verifications ON order_verifications;
CREATE TRIGGER inventory_verifications AFTER INSERT OR UPDATE OF status ON order_verifications FOR EACH ROW EXECUTE FUNCTION inventory_move();
`;
