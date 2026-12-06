<?php
/**
 * Smoke test inside a real WordPress + WooCommerce (wp eval-file; run by run.sh or wp-env).
 * Writes the REST JSON of a real product and its variations to $FAIC_OUT for the API's mapper
 * test. Exits through WP_CLI::error on the first failed check.
 */

// phpcs:disable

$out = getenv( 'FAIC_OUT' ) ?: '/tmp/faic-out';
wp_mkdir_p( $out );

function faic_check( bool $ok, string $what ): void {
	if ( ! $ok ) {
		WP_CLI::error( 'FAIL: ' . $what );
	}
	WP_CLI::log( 'ok   ' . $what );
}

$admin = get_user_by( 'login', 'admin' );
wp_set_current_user( 0 );

faic_check( class_exists( 'FAIC_Webhooks' ) && class_exists( 'WooCommerce' ), 'plugin and WooCommerce loaded' );
$routes = rest_get_server()->get_routes();
faic_check( isset( $routes['/wc-fashion-ai/v1/handshake'] ), 'handshake route registered' );

$hs = static function ( array $body ): WP_REST_Response {
	$req = new WP_REST_Request( 'POST', '/wc-fashion-ai/v1/handshake' );
	$req->set_header( 'content-type', 'application/json' );
	$req->set_body( wp_json_encode( $body ) );
	return rest_do_request( $req );
};
$body = array(
	'connectionId' => 'cmconn0123456789',
	'secret'       => str_repeat( 'ab', 32 ),
	'platformUrl'  => 'http://127.0.0.1:9',
	'panelUrl'     => 'http://127.0.0.1:9/dashboard',
);
faic_check( in_array( $hs( $body )->get_status(), array( 401, 403 ), true ), 'handshake refused without a WooCommerce user' );
wp_set_current_user( $admin->ID );
faic_check( 409 === $hs( $body )->get_status(), 'handshake refused without a pairing in progress' );
update_option( 'faic_pairing_started', (string) time(), false );
$res = $hs( $body );
faic_check( 200 === $res->get_status() && FAIC_VERSION === $res->get_data()['pluginVersion'], 'handshake stores the connection' );
faic_check( 'cmconn0123456789' === get_option( 'faic_connection_id' ), 'connection id saved' );

// HPOS compatibility is declared.
if ( class_exists( \Automattic\WooCommerce\Utilities\FeaturesUtil::class ) && method_exists( \Automattic\WooCommerce\Internal\Features\FeaturesController::class, 'get_compatible_plugins_for_feature' ) ) {
	$compat = wc_get_container()->get( \Automattic\WooCommerce\Internal\Features\FeaturesController::class )->get_compatible_plugins_for_feature( 'custom_order_tables', true );
	faic_check( in_array( 'fashion-ai-connector/fashion-ai-connector.php', $compat['compatible'] ?? array(), true ), 'HPOS compatibility declared' );
}

// A variable product with a size attribute and measurements on a variation.
$term = wp_insert_term( 'پیراهن مردانه', 'product_cat' );
$cat  = is_wp_error( $term ) ? (int) $term->get_error_data() : (int) $term['term_id'];
$attr = new WC_Product_Attribute();
$attr->set_name( 'سایز' );
$attr->set_options( array( 'M', 'L' ) );
$attr->set_visible( true );
$attr->set_variation( true );
$product = new WC_Product_Variable();
$product->set_name( 'پیراهن آزمایشی' );
$product->set_status( 'publish' );
$product->set_category_ids( array( $cat ) );
$product->set_attributes( array( $attr ) );
$product->update_meta_data( 'fai_model_height', '180' );
$product_id = $product->save();
foreach ( array( 'M' => '1250000', 'L' => '1300000' ) as $size => $price ) {
	$v = new WC_Product_Variation();
	$v->set_parent_id( $product_id );
	$v->set_attributes( array( sanitize_title( 'سایز' ) => $size ) );
	$v->set_regular_price( $price );
	$v->update_meta_data( 'fai_measurements', wp_json_encode( array( 'length' => 'M' === $size ? 70 : 72, 'chest_flat' => 52.5 ) ) );
	$v->save();
}
WC_Product_Variable::sync( $product_id );
$pending = as_get_scheduled_actions( array( 'hook' => 'faic_send_webhook', 'status' => ActionScheduler_Store::STATUS_PENDING, 'per_page' => 50 ), 'ids' );
faic_check( count( $pending ) >= 1, 'product save queued a webhook in Action Scheduler (' . count( $pending ) . ')' );
$args = array();
foreach ( as_get_scheduled_actions( array( 'hook' => 'faic_send_webhook', 'status' => ActionScheduler_Store::STATUS_PENDING, 'per_page' => 50 ) ) as $action ) {
	$args[] = $action->get_args();
}
faic_check( in_array( array( 'product.created', (string) $product_id ), array_map( static fn ( $a ) => array_slice( $a, 0, 2 ), $args ), true ), 'product.created queued for the product' );

// The platform is unreachable here: the delivery is rescheduled with the same delivery id.
$first = $args[0];
do_action_ref_array( 'faic_send_webhook', $first );
$retries = as_get_scheduled_actions( array( 'hook' => 'faic_send_webhook', 'status' => ActionScheduler_Store::STATUS_PENDING, 'args' => array( $first[0], $first[1], $first[2], 1 ) ), 'ids' );
faic_check( 1 === count( $retries ), 'failed delivery retried with the same delivery id' );

// Size table shortcode from local meta.
update_option( 'faic_measurement_labels', array( 'length' => 'قد لباس', 'chest_flat' => 'عرض سینه' ) );
$html = do_shortcode( '[fashion_ai_size_table product="' . $product_id . '"]' );
faic_check( str_contains( $html, 'قد لباس' ) && str_contains( $html, '<th>M</th>' ) && str_contains( $html, '52.5' ), 'size table shortcode' );

// What the platform will read: REST v3 product and variations (meta included).
$p = rest_do_request( new WP_REST_Request( 'GET', '/wc/v3/products/' . $product_id ) );
faic_check( 200 === $p->get_status(), 'REST product readable' );
$vreq = new WP_REST_Request( 'GET', '/wc/v3/products/' . $product_id . '/variations' );
$vres = rest_do_request( $vreq );
$vars = $vres->get_data();
$has  = false;
foreach ( $vars as $var ) {
	foreach ( $var['meta_data'] as $m ) {
		$has = $has || 'fai_measurements' === $m->key || ( is_array( $m ) && 'fai_measurements' === $m['key'] );
	}
}
faic_check( $has, 'variation meta fai_measurements returned by REST' );
file_put_contents( $out . '/product.json', wp_json_encode( rest_get_server()->response_to_data( $p, false ), JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT ) );
file_put_contents( $out . '/variations.json', wp_json_encode( rest_get_server()->response_to_data( $vres, false ), JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT ) );
$cur = rest_do_request( new WP_REST_Request( 'GET', '/wc/v3/settings/general/woocommerce_currency' ) );
faic_check( 200 === $cur->get_status(), 'currency setting readable' );

WP_CLI::success( 'smoke passed on WordPress ' . get_bloginfo( 'version' ) . ', WooCommerce ' . WC()->version . ', PHP ' . PHP_VERSION );
