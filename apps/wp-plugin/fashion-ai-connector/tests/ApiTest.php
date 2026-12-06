<?php

declare(strict_types=1);

namespace FAIC\Tests;

use Brain\Monkey\Functions;

final class ApiTest extends TestCase {

	private array $sent = array();

	private function respond( int $status, array $body ): void {
		Functions\when( 'wp_remote_request' )->alias(
			function ( $url, $args ) use ( $status, $body ) {
				$this->sent[] = array( $url, $args );
				return array( 'status' => $status, 'body' => json_encode( $body ) );
			}
		);
		Functions\when( 'is_wp_error' )->justReturn( false );
		Functions\when( 'wp_remote_retrieve_response_code' )->alias( fn ( $r ) => $r['status'] );
		Functions\when( 'wp_remote_retrieve_body' )->alias( fn ( $r ) => $r['body'] );
	}

	public function test_a_request_is_signed_over_the_exact_body_and_path(): void {
		$settings = $this->connect();
		$this->respond( 200, array( 'status' => 'PROCESSED' ) );
		$api = new \FAIC_Api( $settings );
		$res = $api->webhook( array( 'topic' => 'product.updated', 'resourceId' => '42', 'dateModified' => null ), 'del-1' );
		$this->assertSame( array( 'status' => 'PROCESSED' ), $res );
		[ $url, $args ] = $this->sent[0];
		$this->assertSame( 'https://api.example.test/v1/integrations/woocommerce/webhook', $url );
		$this->assertSame( 0, $args['redirection'] );
		$h = $args['headers'];
		$this->assertSame( 'del-1', $h['X-Fai-Delivery'] );
		$this->assertSame(
			\FAIC_Signer::sign( $settings->secret(), $h['X-Fai-Timestamp'], 'POST', '/v1/integrations/woocommerce/webhook', 'del-1', $args['body'] ),
			$h['X-Fai-Signature']
		);
	}

	public function test_platform_errors_become_coded_exceptions(): void {
		$this->respond( 409, array( 'error' => array( 'code' => 'WOO_PRODUCT_NOT_LINKED', 'message' => 'پیام' ) ) );
		$api = new \FAIC_Api( $this->connect() );
		try {
			$api->sync();
			$this->fail( 'no exception' );
		} catch ( \FAIC_Api_Error $e ) {
			$this->assertSame( 'WOO_PRODUCT_NOT_LINKED', $e->error_code );
			$this->assertSame( 409, $e->status );
			$this->assertSame( 'پیام', $e->getMessage() );
		}
	}

	public function test_nothing_is_sent_before_the_connection(): void {
		$this->respond( 200, array() );
		$this->expectException( \FAIC_Api_Error::class );
		( new \FAIC_Api( new \FAIC_Settings() ) )->status();
	}

	public function test_photoshoot_sends_the_idempotency_key(): void {
		$this->respond( 200, array( 'batchId' => 'b1', 'reviewUrl' => 'x' ) );
		( new \FAIC_Api( $this->connect() ) )->photoshoot( array( 'productId' => '1' ), 'key-1' );
		$this->assertSame( 'key-1', $this->sent[0][1]['headers']['Idempotency-Key'] );
	}
}
