<?php
/**
 * Plugin Name:          Fashion AI Connector
 * Description:          اتصال فروشگاه ووکامرس به پلتفرم هوشمند پوشاک: همگام‌سازی محصولات، ابعاد، عکاسی مجازی و جدول سایز.
 * Version:              0.1.0
 * Requires at least:    6.4
 * Requires PHP:         8.1
 * Author:               Fashion AI
 * Text Domain:          fashion-ai-connector
 * Domain Path:          /languages
 * WC requires at least: 8.0
 * WC tested up to:      11.3
 * License:              GPL-2.0-or-later
 *
 * @package FashionAiConnector
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

define( 'FAIC_VERSION', '0.1.0' );
define( 'FAIC_FILE', __FILE__ );
define( 'FAIC_DIR', __DIR__ );
if ( ! defined( 'FAIC_DEFAULT_PLATFORM_URL' ) ) {
	define( 'FAIC_DEFAULT_PLATFORM_URL', 'https://api.fashion-ai.ir' );
}

require_once FAIC_DIR . '/includes/class-signer.php';
require_once FAIC_DIR . '/includes/class-settings.php';
require_once FAIC_DIR . '/includes/class-api.php';
require_once FAIC_DIR . '/includes/class-handshake.php';
require_once FAIC_DIR . '/includes/class-webhooks.php';
require_once FAIC_DIR . '/includes/class-sales.php';
require_once FAIC_DIR . '/includes/class-measurements.php';
require_once FAIC_DIR . '/includes/class-admin.php';
require_once FAIC_DIR . '/includes/class-photoshoot.php';
require_once FAIC_DIR . '/includes/class-frontend.php';
require_once FAIC_DIR . '/includes/class-size-charts.php';

// HPOS: the plugin never touches order tables (Requirement 6).
add_action(
	'before_woocommerce_init',
	static function (): void {
		if ( class_exists( \Automattic\WooCommerce\Utilities\FeaturesUtil::class ) ) {
			\Automattic\WooCommerce\Utilities\FeaturesUtil::declare_compatibility( 'custom_order_tables', FAIC_FILE, true );
		}
	}
);

add_action(
	'plugins_loaded',
	static function (): void {
		load_plugin_textdomain( 'fashion-ai-connector', false, dirname( plugin_basename( FAIC_FILE ) ) . '/languages' );
		if ( ! class_exists( 'WooCommerce' ) ) {
			return;
		}
		$settings = new FAIC_Settings();
		$api      = new FAIC_Api( $settings );
		( new FAIC_Handshake( $settings ) )->register();
		( new FAIC_Webhooks( $settings, $api ) )->register();
		( new FAIC_Sales( $settings, $api ) )->register();
		( new FAIC_Measurements( $settings, $api ) )->register();
		( new FAIC_Admin( $settings, $api ) )->register();
		( new FAIC_Photoshoot( $settings, $api ) )->register();
		( new FAIC_Frontend( $settings ) )->register();
		( new FAIC_Size_Charts( $settings, $api ) )->register();
	}
);
