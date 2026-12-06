<?php
/**
 * Removes the plugin's options (the platform keeps the shop's products and history).
 *
 * @package FashionAiConnector
 */

defined( 'WP_UNINSTALL_PLUGIN' ) || exit;

foreach ( array( 'faic_platform_url', 'faic_connection_id', 'faic_secret', 'faic_panel_url', 'faic_pairing_started', 'faic_auto_insert', 'faic_measurement_labels', 'faic_tryon_enabled' ) as $faic_option ) {
	delete_option( $faic_option );
}
delete_transient( 'faic_status' );
delete_transient( 'faic_categories' );
