<?php
/**
 * Unit tests without WordPress (Brain Monkey stubs the WP functions). The wp-env run
 * (.wp-env.json) loads the plugin in a real WordPress + WooCommerce.
 */

declare(strict_types=1);

define( 'ABSPATH', __DIR__ . '/' );
define( 'FAIC_VERSION', '0.1.0' );
define( 'FAIC_FILE', dirname( __DIR__ ) . '/fashion-ai-connector.php' );
define( 'FAIC_DIR', dirname( __DIR__ ) );
define( 'FAIC_DEFAULT_PLATFORM_URL', 'https://api.example.test' );
define( 'MINUTE_IN_SECONDS', 60 );

require dirname( __DIR__ ) . '/vendor/autoload.php';
require __DIR__ . '/wp-stubs.php';
require __DIR__ . '/TestCase.php';
