<?php
/**
 * Completed and refunded order lines → signed events (M3.3, ADR 0031): the platform's size model
 * learns which products run small or large. Only product, size, quantity and a coded reason are
 * sent; nothing about the buyer. The platform records them only when the seller has consented in
 * the panel; without it they are dropped there. Sent from Action Scheduler (never while WordPress
 * answers a request) and retried like the product webhooks.
 *
 * @package FashionAiConnector
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

class FAIC_Sales {

	public const ACTION = 'faic_send_sales';
	public const GROUP  = 'fashion-ai-connector';

	/** Words in a refund reason → the platform's reason codes (first match wins). */
	private const REASON_WORDS = array(
		'SMALL'           => array( 'کوچک', 'تنگ', 'small', 'tight' ),
		'LARGE'           => array( 'بزرگ', 'گشاد', 'large', 'big', 'loose' ),
		'SHORT'           => array( 'کوتاه', 'short' ),
		'LONG'            => array( 'بلند', 'long' ),
		'COLOR_DIFFERENT' => array( 'رنگ', 'color', 'colour' ),
		'QUALITY'         => array( 'کیفیت', 'پاره', 'خراب', 'quality', 'damaged', 'defect' ),
	);

	public function __construct( private FAIC_Settings $settings, private FAIC_Api $api ) {}

	public function register(): void {
		add_action( 'woocommerce_order_status_completed', array( $this, 'on_completed' ), 20, 1 );
		add_action( 'woocommerce_order_refunded', array( $this, 'on_refunded' ), 20, 2 );
		add_action( self::ACTION, array( $this, 'send' ), 10, 4 );
	}

	public function on_completed( $order_id ): void {
		$this->queue( 'SALE', (int) $order_id );
	}

	public function on_refunded( $order_id, $refund_id ): void {
		$this->queue( 'RETURN', (int) $refund_id );
	}

	public function queue( string $kind, int $id ): void {
		if ( $id <= 0 || ! $this->settings->is_connected() ) {
			return;
		}
		as_enqueue_async_action( self::ACTION, array( $kind, (string) $id, FAIC_Signer::delivery_id(), 0 ), self::GROUP );
	}

	/** Action Scheduler job: the events of one order (SALE) or one refund (RETURN). */
	public function send( string $kind, string $id, string $delivery, int $attempt = 0 ): void {
		$events = 'SALE' === $kind ? $this->sale_events( (int) $id ) : $this->return_events( (int) $id );
		if ( array() === $events ) {
			return;
		}
		try {
			$this->api->sales_events( array( 'events' => $events ), $delivery );
		} catch ( FAIC_Api_Error $e ) {
			$retry    = FAIC_Webhooks::RETRY_MINUTES[ $attempt ] ?? null;
			$hopeless = $e->status >= 400 && $e->status < 500 && 429 !== $e->status;
			if ( null !== $retry && ! $hopeless ) {
				as_schedule_single_action( time() + $retry * MINUTE_IN_SECONDS, self::ACTION, array( $kind, $id, $delivery, $attempt + 1 ), self::GROUP );
			}
		}
	}

	/** @return list<array<string, mixed>> */
	public function sale_events( int $order_id ): array {
		$order = wc_get_order( $order_id );
		if ( ! $order ) {
			return array();
		}
		$out = array();
		foreach ( $order->get_items() as $item ) {
			$qty = (int) $item->get_quantity();
			if ( $qty <= 0 || (int) $item->get_product_id() <= 0 ) {
				continue;
			}
			$out[] = array(
				'kind'         => 'SALE',
				'lineId'       => (string) $item->get_id(),
				'wooProductId' => (string) $item->get_product_id(),
				'size'         => self::size_of( $item ),
				'quantity'     => min( 50, $qty ),
			);
		}
		return array_slice( $out, 0, 100 );
	}

	/** @return list<array<string, mixed>> */
	public function return_events( int $refund_id ): array {
		$refund = wc_get_order( $refund_id );
		if ( ! $refund ) {
			return array();
		}
		$reason = self::reason_of( (string) $refund->get_reason() );
		$out    = array();
		foreach ( $refund->get_items() as $item ) {
			$line = (int) $item->get_meta( '_refunded_item_id' );
			$qty  = abs( (int) $item->get_quantity() );
			if ( $line <= 0 || $qty <= 0 || (int) $item->get_product_id() <= 0 ) {
				continue;
			}
			$out[] = array(
				'kind'         => 'RETURN',
				'lineId'       => (string) $line,
				'wooProductId' => (string) $item->get_product_id(),
				'size'         => self::size_of( $item ),
				'quantity'     => min( 50, $qty ),
				'reason'       => $reason,
			);
		}
		return array_slice( $out, 0, 100 );
	}

	/** The size of a line: a variation attribute named size (pa_size, سایز, ...), else null. */
	public static function size_of( $item ): ?string {
		foreach ( (array) $item->get_meta_data() as $meta ) {
			$data = method_exists( $meta, 'get_data' ) ? $meta->get_data() : (array) $meta;
			$key  = strtolower( (string) ( $data['key'] ?? '' ) );
			if ( str_contains( $key, 'size' ) || str_contains( $key, 'سایز' ) ) {
				$value = trim( (string) ( $data['value'] ?? '' ) );
				return '' === $value ? null : mb_substr( strtoupper( $value ), 0, 12 );
			}
		}
		return null;
	}

	/** A coded reason from the refund's free text; OTHER when nothing matches. */
	public static function reason_of( string $text ): string {
		$text = mb_strtolower( $text );
		foreach ( self::REASON_WORDS as $code => $words ) {
			foreach ( $words as $word ) {
				if ( '' !== $text && str_contains( $text, $word ) ) {
					return $code;
				}
			}
		}
		return 'OTHER';
	}
}
