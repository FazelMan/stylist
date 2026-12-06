<?php

declare(strict_types=1);

namespace FAIC\Tests;

use Brain\Monkey\Functions;
use Mockery;

final class AdminTest extends TestCase {

	public function test_pairing_code_is_cleaned(): void {
		$this->assertSame( 'AB12CD34', \FAIC_Admin::clean_code( ' ab12-cd34 ' ) );
		$this->assertSame( 'AB12CD34', \FAIC_Admin::clean_code( 'ab۱۲cd۳۴' ) );
		$this->assertSame( '', \FAIC_Admin::clean_code( 'short' ) );
	}

	public function test_only_changed_maps_are_sent_and_empty_removes(): void {
		$changes = \FAIC_Admin::map_changes(
			array( '15' => 'top.shirt', '16' => '', '17' => 'bottom.jeans' ),
			array( 15 => 'پیراهن', 16 => 'کفش', 17 => 'شلوار', 18 => 'بدون انتخاب' ),
			array( '15' => 'top.shirt', '16' => 'top.tshirt' )
		);
		$this->assertSame(
			array(
				array( 'wooCategoryId' => '16', 'wooName' => 'کفش', 'categoryId' => null ),
				array( 'wooCategoryId' => '17', 'wooName' => 'شلوار', 'categoryId' => 'bottom.jeans' ),
			),
			$changes
		);
	}

	public function test_authorize_url_asks_read_write_and_calls_back_the_platform_with_the_site(): void {
		Functions\when( 'home_url' )->alias( fn ( $p = '' ) => 'https://shop.example.ir' . $p );
		Functions\when( 'admin_url' )->alias( fn ( $p = '' ) => 'https://shop.example.ir/wp-admin/' . $p );
		Functions\when( 'add_query_arg' )->alias(
			function ( $args, $url ) {
				return $url . ( str_contains( $url, '?' ) ? '&' : '?' ) . http_build_query( $args, '', '&', PHP_QUERY_RFC3986 );
			}
		);
		$admin = new \FAIC_Admin( $this->connect(), Mockery::mock( \FAIC_Api::class ) );
		$url   = $admin->authorize_url( 'AB12CD34' );
		$this->assertStringStartsWith( 'https://shop.example.ir/wc-auth/v1/authorize?', $url );
		parse_str( (string) parse_url( $url, PHP_URL_QUERY ), $q );
		$this->assertSame( 'read_write', $q['scope'] );
		$this->assertSame( 'AB12CD34', urldecode( $q['user_id'] ) );
		$this->assertSame(
			'https://api.example.test/v1/integrations/woocommerce/callback?site=' . rawurlencode( 'https://shop.example.ir' ),
			urldecode( $q['callback_url'] )
		);
	}
}
