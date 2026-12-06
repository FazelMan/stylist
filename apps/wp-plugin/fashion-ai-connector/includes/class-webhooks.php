<?php
/**
 * Product changes → Action Scheduler → signed webhook (M1.10 plugin item 4, Q195). Nothing is
 * sent while WordPress answers the seller's request: hooks only queue an async action, at most
 * one per product and topic per request. A failed delivery is retried with the same delivery id
 * (the platform applies it once) after 1, 5, 15, 60 and 240 minutes.
 *
 * @package FashionAiConnector
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

class FAIC_Webhooks {

	public const ACTION = 'faic_send_webhook';
	public const GROUP  = 'fashion-ai-connector';
	/** Minutes before each retry. */
	public const RETRY_MINUTES = array( 1, 5, 15, 60, 240 );

	/** @var array<string, true> product:topic queued in this request */
	private array $queued = array();

	public function __construct( private FAIC_Settings $settings, private FAIC_Api $api ) {}

	public function register(): void {
		add_action( 'woocommerce_new_product', array( $this, 'on_created' ), 20, 1 );
		add_action( 'woocommerce_update_product', array( $this, 'on_updated' ), 20, 1 );
		add_action( 'woocommerce_update_product_variation', array( $this, 'on_variation' ), 20, 1 );
		add_action( 'woocommerce_new_product_variation', array( $this, 'on_variation' ), 20, 1 );
		add_action( 'woocommerce_product_set_stock', array( $this, 'on_stock' ), 20, 1 );
		add_action( 'woocommerce_variation_set_stock', array( $this, 'on_stock' ), 20, 1 );
		add_action( 'woocommerce_delete_product', array( $this, 'on_deleted' ), 20, 1 );
		add_action( 'wp_trash_post', array( $this, 'on_trashed' ), 20, 1 );
		add_action( 'untrashed_post', array( $this, 'on_restored' ), 20, 1 );
		add_action( self::ACTION, array( $this, 'send' ), 10, 4 );
	}

	public function on_created( $product_id ): void {
		$this->queue( 'product.created', (int) $product_id );
	}

	public function on_updated( $product_id ): void {
		$this->queue( 'product.updated', (int) $product_id );
	}

	/** A variation change is a change of its parent product. */
	public function on_variation( $variation_id ): void {
		$parent = (int) wp_get_post_parent_id( (int) $variation_id );
		if ( $parent > 0 ) {
			$this->queue( 'product.updated', $parent );
		}
	}

	/** @param WC_Product $product */
	public function on_stock( $product ): void {
		if ( ! is_object( $product ) || ! method_exists( $product, 'get_id' ) ) {
			return;
		}
		$parent = method_exists( $product, 'get_parent_id' ) ? (int) $product->get_parent_id() : 0;
		$this->queue( 'product.updated', $parent > 0 ? $parent : (int) $product->get_id() );
	}

	public function on_deleted( $product_id ): void {
		$this->queue( 'product.deleted', (int) $product_id );
	}

	public function on_trashed( $post_id ): void {
		if ( 'product' === get_post_type( (int) $post_id ) ) {
			$this->queue( 'product.deleted', (int) $post_id );
		}
	}

	public function on_restored( $post_id ): void {
		if ( 'product' === get_post_type( (int) $post_id ) ) {
			$this->queue( 'product.restored', (int) $post_id );
		}
	}

	/** Queues one delivery (deduplicated within the request). */
	public function queue( string $topic, int $product_id ): void {
		if ( $product_id <= 0 || ! $this->settings->is_connected() ) {
			return;
		}
		$key = $product_id . ':' . $topic;
		if ( isset( $this->queued[ $key ] ) ) {
			return;
		}
		$this->queued[ $key ] = true;
		as_enqueue_async_action(
			self::ACTION,
			array( $topic, (string) $product_id, FAIC_Signer::delivery_id(), 0 ),
			self::GROUP
		);
	}

	/**
	 * Action Scheduler job: signs and posts the event. The body carries no product data; the
	 * platform reads the product from the REST API (Q195).
	 */
	public function send( string $topic, string $product_id, string $delivery, int $attempt = 0 ): void {
		$body = array(
			'topic'        => $topic,
			'resourceId'   => $product_id,
			'dateModified' => $this->date_modified( (int) $product_id, $topic ),
		);
		try {
			$this->api->webhook( $body, $delivery );
		} catch ( FAIC_Api_Error $e ) {
			$retry = self::RETRY_MINUTES[ $attempt ] ?? null;
			// 4xx other than 429 will not get better by retrying (e.g. disconnected).
			$hopeless = $e->status >= 400 && $e->status < 500 && 429 !== $e->status;
			if ( null !== $retry && ! $hopeless ) {
				as_schedule_single_action(
					time() + $retry * MINUTE_IN_SECONDS,
					self::ACTION,
					array( $topic, $product_id, $delivery, $attempt + 1 ),
					self::GROUP
				);
			}
		}
	}

	/** date_modified_gmt of the product as ISO-8601 UTC, or null (deleted). */
	public function date_modified( int $product_id, string $topic ): ?string {
		if ( 'product.deleted' === $topic ) {
			return null;
		}
		$product = wc_get_product( $product_id );
		if ( ! $product ) {
			return null;
		}
		$date = $product->get_date_modified();
		return $date ? gmdate( 'Y-m-d\TH:i:s\Z', $date->getTimestamp() ) : null;
	}
}
