<?php

declare(strict_types=1);

namespace FAIC\Tests;

use Brain\Monkey\Functions;
use Mockery;

/** M3.3 (ADR 0031): completed and refunded order lines → signed events, nothing about the buyer. */
final class SalesTest extends TestCase {

	private function item( int $id, int $product, int $qty, array $meta = array(), int $refunded = 0 ) {
		$item = Mockery::mock();
		$item->shouldReceive( 'get_id' )->andReturn( $id );
		$item->shouldReceive( 'get_product_id' )->andReturn( $product );
		$item->shouldReceive( 'get_quantity' )->andReturn( $qty );
		$item->shouldReceive( 'get_meta_data' )->andReturn(
			array_map( fn ( $k, $v ) => (object) array( 'key' => $k, 'value' => $v ), array_keys( $meta ), $meta )
		);
		$item->shouldReceive( 'get_meta' )->with( '_refunded_item_id' )->andReturn( $refunded );
		return $item;
	}

	public function test_reason_words_map_to_codes(): void {
		$this->assertSame( 'SMALL', \FAIC_Sales::reason_of( 'سایز کوچک بود' ) );
		$this->assertSame( 'LARGE', \FAIC_Sales::reason_of( 'خیلی گشاد' ) );
		$this->assertSame( 'LONG', \FAIC_Sales::reason_of( 'آستین بلند بود' ) );
		$this->assertSame( 'COLOR_DIFFERENT', \FAIC_Sales::reason_of( 'رنگش با عکس فرق داشت' ) );
		$this->assertSame( 'OTHER', \FAIC_Sales::reason_of( 'پشیمان شدم' ) );
		$this->assertSame( 'OTHER', \FAIC_Sales::reason_of( '' ) );
	}

	public function test_a_completed_order_sends_its_lines_with_size_and_no_buyer_data(): void {
		$order = Mockery::mock();
		$order->shouldReceive( 'get_items' )->andReturn(
			array(
				$this->item( 9001, 501, 2, array( 'pa_size' => 'm', 'pa_color' => 'black' ) ),
				$this->item( 9002, 502, 1, array( 'سایز' => '38' ) ),
				$this->item( 9003, 0, 1 ),
			)
		);
		Functions\when( 'wc_get_order' )->justReturn( $order );
		$sales = new \FAIC_Sales( $this->connect(), Mockery::mock( \FAIC_Api::class ) );
		$this->assertSame(
			array(
				array( 'kind' => 'SALE', 'lineId' => '9001', 'wooProductId' => '501', 'size' => 'M', 'quantity' => 2 ),
				array( 'kind' => 'SALE', 'lineId' => '9002', 'wooProductId' => '502', 'size' => '38', 'quantity' => 1 ),
			),
			$sales->sale_events( 77 )
		);
	}

	public function test_a_refund_sends_the_original_line_with_a_coded_reason(): void {
		$refund = Mockery::mock();
		$refund->shouldReceive( 'get_reason' )->andReturn( 'سایز تنگ بود' );
		$refund->shouldReceive( 'get_items' )->andReturn( array( $this->item( 9100, 501, -1, array( 'pa_size' => 'M' ), 9001 ) ) );
		Functions\when( 'wc_get_order' )->justReturn( $refund );
		$api = Mockery::mock( \FAIC_Api::class );
		$api->shouldReceive( 'sales_events' )->once()->with(
			array(
				'events' => array(
					array(
						'kind'         => 'RETURN',
						'lineId'       => '9001',
						'wooProductId' => '501',
						'size'         => 'M',
						'quantity'     => 1,
						'reason'       => 'SMALL',
					),
				),
			),
			'del-1'
		)->andReturn( array( 'accepted' => 1, 'skipped' => 0 ) );
		( new \FAIC_Sales( $this->connect(), $api ) )->send( 'RETURN', '88', 'del-1' );
	}

	public function test_nothing_is_queued_when_not_connected(): void {
		Functions\expect( 'as_enqueue_async_action' )->never();
		( new \FAIC_Sales( new \FAIC_Settings(), Mockery::mock( \FAIC_Api::class ) ) )->on_completed( 5 );
		$this->addToAssertionCount( 1 );
	}
}
