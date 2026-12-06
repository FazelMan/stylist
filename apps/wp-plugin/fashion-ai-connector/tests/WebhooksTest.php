<?php

declare(strict_types=1);

namespace FAIC\Tests;

use Brain\Monkey\Functions;
use Mockery;

final class WebhooksTest extends TestCase {

	public function test_hooks_only_queue_one_async_action_per_product_and_topic(): void {
		$queued = array();
		Functions\when( 'as_enqueue_async_action' )->alias(
			function ( $hook, $args, $group ) use ( &$queued ) {
				$queued[] = array( $hook, $args, $group );
				return 1;
			}
		);
		$webhooks = new \FAIC_Webhooks( $this->connect(), Mockery::mock( \FAIC_Api::class ) );
		$webhooks->on_updated( 42 );
		$webhooks->on_updated( '42' );
		$webhooks->on_created( 43 );
		$this->assertCount( 2, $queued );
		$this->assertSame( 'faic_send_webhook', $queued[0][0] );
		$this->assertSame( array( 'product.updated', '42' ), array_slice( $queued[0][1], 0, 2 ) );
		$this->assertSame( 0, $queued[0][1][3] );
	}

	public function test_a_variation_change_is_its_parents_update(): void {
		$queued = array();
		Functions\when( 'as_enqueue_async_action' )->alias(
			function ( $hook, $args ) use ( &$queued ) {
				$queued[] = $args;
				return 1;
			}
		);
		Functions\when( 'wp_get_post_parent_id' )->justReturn( 77 );
		( new \FAIC_Webhooks( $this->connect(), Mockery::mock( \FAIC_Api::class ) ) )->on_variation( 78 );
		$this->assertSame( array( 'product.updated', '77' ), array_slice( $queued[0], 0, 2 ) );
	}

	public function test_nothing_is_queued_when_not_connected(): void {
		Functions\expect( 'as_enqueue_async_action' )->never();
		( new \FAIC_Webhooks( new \FAIC_Settings(), Mockery::mock( \FAIC_Api::class ) ) )->on_updated( 42 );
		$this->addToAssertionCount( 1 );
	}

	public function test_a_failed_delivery_is_retried_with_the_same_delivery_id(): void {
		Functions\when( 'wc_get_product' )->justReturn( false );
		$api = Mockery::mock( \FAIC_Api::class );
		$api->shouldReceive( 'webhook' )
			->once()
			->with( array( 'topic' => 'product.updated', 'resourceId' => '42', 'dateModified' => null ), 'del-9' )
			->andThrow( new \FAIC_Api_Error( 'WOO_SYNC_FAILED', 502 ) );
		Functions\expect( 'as_schedule_single_action' )
			->once()
			->with( Mockery::type( 'int' ), 'faic_send_webhook', array( 'product.updated', '42', 'del-9', 2 ), 'fashion-ai-connector' );
		( new \FAIC_Webhooks( $this->connect(), $api ) )->send( 'product.updated', '42', 'del-9', 1 );
	}

	public function test_a_refused_delivery_and_the_last_attempt_are_not_retried(): void {
		Functions\when( 'wc_get_product' )->justReturn( false );
		$api = Mockery::mock( \FAIC_Api::class );
		$api->shouldReceive( 'webhook' )->andThrow( new \FAIC_Api_Error( 'WOO_SIGNATURE_INVALID', 401 ) );
		Functions\expect( 'as_schedule_single_action' )->never();
		$w = new \FAIC_Webhooks( $this->connect(), $api );
		$w->send( 'product.updated', '42', 'del-9', 0 );
		$api2 = Mockery::mock( \FAIC_Api::class );
		$api2->shouldReceive( 'webhook' )->andThrow( new \FAIC_Api_Error( 'UNREACHABLE', 0 ) );
		( new \FAIC_Webhooks( $this->connect(), $api2 ) )->send( 'product.updated', '42', 'del-9', 5 );
		$this->addToAssertionCount( 1 );
	}

	public function test_date_modified_is_utc_iso_and_null_for_a_deletion(): void {
		$date    = new \DateTimeImmutable( '2026-12-01 13:30:00', new \DateTimeZone( 'Asia/Tehran' ) );
		$product = Mockery::mock();
		$product->shouldReceive( 'get_date_modified' )->andReturn( $date );
		Functions\when( 'wc_get_product' )->justReturn( $product );
		$w = new \FAIC_Webhooks( $this->connect(), Mockery::mock( \FAIC_Api::class ) );
		$this->assertSame( '2026-12-01T10:00:00Z', $w->date_modified( 42, 'product.updated' ) );
		$this->assertNull( $w->date_modified( 42, 'product.deleted' ) );
	}
}
