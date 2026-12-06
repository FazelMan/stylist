<?php

declare(strict_types=1);

namespace FAIC\Tests;

use Brain\Monkey;
use Brain\Monkey\Functions;
use Mockery\Adapter\Phpunit\MockeryPHPUnitIntegration;

abstract class TestCase extends \PHPUnit\Framework\TestCase {

	use MockeryPHPUnitIntegration;

	/** @var array<string, mixed> */
	protected array $options = array();

	protected function setUp(): void {
		parent::setUp();
		Monkey\setUp();
		$this->options = array();
		Functions\when( 'get_option' )->alias( fn ( $k, $d = false ) => $this->options[ $k ] ?? $d );
		Functions\when( 'update_option' )->alias(
			function ( $k, $v ) {
				$this->options[ $k ] = $v;
				return true;
			}
		);
		Functions\when( 'delete_option' )->alias(
			function ( $k ) {
				unset( $this->options[ $k ] );
				return true;
			}
		);
		Functions\when( 'get_transient' )->justReturn( false );
		Functions\when( 'set_transient' )->justReturn( true );
		Functions\when( 'delete_transient' )->justReturn( true );
		Functions\stubTranslationFunctions();
		Functions\stubEscapeFunctions();
		Functions\when( 'untrailingslashit' )->alias( fn ( $s ) => rtrim( (string) $s, '/\\' ) );
		Functions\when( 'esc_url_raw' )->returnArg();
		Functions\when( 'sanitize_text_field' )->alias( fn ( $s ) => trim( (string) $s ) );
		Functions\when( 'sanitize_key' )->alias( fn ( $s ) => preg_replace( '/[^a-z0-9_\-]/', '', strtolower( (string) $s ) ) );
		Functions\when( 'absint' )->alias( fn ( $v ) => abs( (int) $v ) );
		Functions\when( 'wp_json_encode' )->alias( fn ( $v, $f = 0 ) => json_encode( $v, $f ) );
		Functions\when( 'wp_parse_url' )->alias( fn ( $u, $c = -1 ) => parse_url( (string) $u, $c ) );
		Functions\when( 'number_format_i18n' )->alias( fn ( $n, $d = 0 ) => number_format( (float) $n, $d ) );
	}

	protected function tearDown(): void {
		Monkey\tearDown();
		parent::tearDown();
	}

	protected function connect(): \FAIC_Settings {
		$this->options['faic_connection_id'] = 'cmconn0123456789';
		$this->options['faic_secret']        = str_repeat( 'ab', 32 );
		$this->options['faic_platform_url']  = 'https://api.example.test';
		return new \FAIC_Settings();
	}
}
