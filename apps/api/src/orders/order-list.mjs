// Keep delivery classification identical for the list, the filters and the counts.
export const orderDeliveryMode=`CASE WHEN NULLIF(carrier,'') IS NOT NULL OR ghn_shop IS NOT NULL
 OR (freight->>'carrier' IS NOT NULL AND freight->>'carrier'<>'manual')
 THEN 'carrier' ELSE 'self' END`;

export const orderListScope=`FROM shop_orders WHERE channel_id=$1 AND (archived_at IS NOT NULL)=$2
 AND ($3::bigint IS NULL OR (created>=$3 AND created<$3+86400000)) AND ($4='' OR code=$4)
 AND ($5='' OR bot_created=($5='agent')) AND ($6='' OR (${orderDeliveryMode})=$6)`;

export const orderListStats=`SELECT count(*) FILTER (WHERE bot_created)::int AS agent,
 count(*) FILTER (WHERE (${orderDeliveryMode})='self')::int AS self,
 count(*) FILTER (WHERE status='delivered')::int AS delivered ${orderListScope}`;
