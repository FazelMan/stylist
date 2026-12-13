-- Read-only exports from the local staging copy of Holiday's WooCommerce database (MariaDB, -B).
-- Run each query to its TSV: parents.tsv, variations.tsv, terms.tsv, attachments.tsv.

-- parents.tsv
SELECT p.ID, p.post_title, REPLACE(REPLACE(LEFT(p.post_excerpt,600),'\t',' '),'\n',' ') AS excerpt, p.post_modified_gmt,
 GROUP_CONCAT(DISTINCT t.name SEPARATOR '|') AS cats,
 (SELECT meta_value FROM wp_postmeta WHERE post_id=(SELECT meta_value FROM wp_postmeta WHERE post_id=p.ID AND meta_key='_thumbnail_id' LIMIT 1) AND meta_key='_wp_attached_file' LIMIT 1) AS thumb,
 (SELECT meta_value FROM wp_postmeta WHERE post_id=p.ID AND meta_key='_product_image_gallery' LIMIT 1) AS gallery,
 (SELECT meta_value FROM wp_postmeta WHERE post_id=p.ID AND meta_key='_price' LIMIT 1) AS price,
 (SELECT meta_value FROM wp_postmeta WHERE post_id=p.ID AND meta_key='_regular_price' LIMIT 1) AS regular,
 (SELECT meta_value FROM wp_postmeta WHERE post_id=p.ID AND meta_key='_sale_price' LIMIT 1) AS sale,
 (SELECT name FROM wp_terms tt2 JOIN wp_term_taxonomy x ON x.term_id=tt2.term_id AND x.taxonomy='product_type' JOIN wp_term_relationships rr ON rr.term_taxonomy_id=x.term_taxonomy_id AND rr.object_id=p.ID LIMIT 1) AS ptype
FROM wp_posts p JOIN wp_term_relationships r ON r.object_id=p.ID JOIN wp_term_taxonomy tt ON tt.term_taxonomy_id=r.term_taxonomy_id AND tt.taxonomy='product_cat' JOIN wp_terms t ON t.term_id=tt.term_id
WHERE p.post_type='product' AND p.post_status='publish'
 AND EXISTS (SELECT 1 FROM wp_postmeta m WHERE m.post_id=p.ID AND m.meta_key='_stock_status' AND m.meta_value='instock')
GROUP BY p.ID;

-- variations.tsv
SELECT v.ID, v.post_parent,
 (SELECT meta_value FROM wp_postmeta WHERE post_id=v.ID AND meta_key='_price' LIMIT 1) AS price,
 (SELECT meta_value FROM wp_postmeta WHERE post_id=v.ID AND meta_key='_regular_price' LIMIT 1) AS regular,
 (SELECT meta_value FROM wp_postmeta WHERE post_id=v.ID AND meta_key='_sale_price' LIMIT 1) AS sale,
 (SELECT meta_value FROM wp_postmeta WHERE post_id=v.ID AND meta_key='_stock_status' LIMIT 1) AS stock,
 (SELECT meta_value FROM wp_postmeta WHERE post_id=v.ID AND meta_key='_sku' LIMIT 1) AS sku,
 (SELECT GROUP_CONCAT(CONCAT(meta_key,'=',meta_value) SEPARATOR '|') FROM wp_postmeta WHERE post_id=v.ID AND meta_key LIKE 'attribute_%') AS attrs,
 (SELECT meta_value FROM wp_postmeta WHERE post_id=(SELECT meta_value FROM wp_postmeta WHERE post_id=v.ID AND meta_key='_thumbnail_id' LIMIT 1) AND meta_key='_wp_attached_file' LIMIT 1) AS img
FROM wp_posts v WHERE v.post_type='product_variation' AND v.post_status='publish'
 AND v.post_parent IN (SELECT post_id FROM wp_postmeta WHERE meta_key='_stock_status' AND meta_value='instock');

-- terms.tsv
SELECT x.taxonomy, t.slug, t.name FROM wp_terms t JOIN wp_term_taxonomy x ON x.term_id=t.term_id WHERE x.taxonomy LIKE 'pa\_%';

-- attachments.tsv
SELECT post_id, meta_value FROM wp_postmeta WHERE meta_key='_wp_attached_file';
