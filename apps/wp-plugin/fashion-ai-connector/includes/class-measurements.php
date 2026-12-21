<?php
/**
 * Garment measurements per size (M1.10 plugin item 2): fields on every variation (and on a
 * simple product) for the keys of the platform category mapped to the product's category, plus
 * the model's height. Stored as product meta the REST API returns (fai_measurements, JSON in cm;
 * fai_model_height). The platform records them as declared by the seller (provenance).
 *
 * @package FashionAiConnector
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

class FAIC_Measurements {

	public const META_MEASUREMENTS = 'fai_measurements';
	public const META_MODEL_HEIGHT = 'fai_model_height';
	public const MAX_CM            = 300;

	public function __construct( private FAIC_Settings $settings, private FAIC_Api $api ) {}

	public function register(): void {
		add_action( 'woocommerce_product_after_variable_attributes', array( $this, 'variation_fields' ), 20, 3 );
		add_action( 'woocommerce_save_product_variation', array( $this, 'save_variation' ), 20, 2 );
		add_action( 'woocommerce_product_options_general_product_data', array( $this, 'product_fields' ) );
		add_action( 'woocommerce_admin_process_product_object', array( $this, 'save_product' ) );
	}

	/**
	 * Measurement keys of the platform category mapped to one of the product's categories.
	 *
	 * @return array<string, string> key => Persian label
	 */
	public function keys_for( int $product_id ): array {
		$data = $this->api->cached_categories();
		if ( ! is_array( $data ) ) {
			return array();
		}
		return self::keys_from( $data, wc_get_product_term_ids( $product_id, 'product_cat' ) );
	}

	/**
	 * @param array<string, mixed> $data          Plugin categories response.
	 * @param array<int|string>    $woo_term_ids  The product's WooCommerce category ids.
	 * @return array<string, string>
	 */
	public static function keys_from( array $data, array $woo_term_ids ): array {
		$category = self::mapped_category( $data, $woo_term_ids );
		if ( null === $category ) {
			return array();
		}
		$labels = (array) ( $data['measurementLabels'] ?? array() );
		foreach ( (array) ( $data['categories'] ?? array() ) as $c ) {
			if ( (string) $c['id'] === $category ) {
				$out = array();
				foreach ( (array) $c['measurementKeys'] as $key ) {
					$out[ (string) $key ] = (string) ( $labels[ $key ] ?? $key );
				}
				return $out;
			}
		}
		return array();
	}

	/**
	 * Cleans posted values: known keys only, numbers in (0, 300] cm, one decimal.
	 *
	 * @param array<string, mixed> $posted
	 * @param array<string, string> $keys
	 * @return array<string, float>
	 */
	public static function sanitize( array $posted, array $keys ): array {
		$out = array();
		foreach ( $keys as $key => $_label ) {
			if ( ! isset( $posted[ $key ] ) ) {
				continue;
			}
			$raw = str_replace( array( '٫', ',' ), '.', self::latin_digits( trim( (string) $posted[ $key ] ) ) );
			if ( '' === $raw || ! is_numeric( $raw ) ) {
				continue;
			}
			$value = round( (float) $raw, 1 );
			if ( $value > 0 && $value <= self::MAX_CM ) {
				$out[ $key ] = $value;
			}
		}
		return $out;
	}

	/**
	 * The platform category mapped to the first of the product's WooCommerce categories that has one.
	 *
	 * @param array<string, mixed> $data         Plugin categories response.
	 * @param array<int|string>    $woo_term_ids The product's WooCommerce category ids.
	 */
	public static function mapped_category( array $data, array $woo_term_ids ): ?string {
		$maps = array();
		foreach ( (array) ( $data['maps'] ?? array() ) as $m ) {
			$maps[ (string) $m['wooCategoryId'] ] = (string) $m['categoryId'];
		}
		foreach ( $woo_term_ids as $term_id ) {
			if ( isset( $maps[ (string) $term_id ] ) ) {
				return $maps[ (string) $term_id ];
			}
		}
		return null;
	}

	/** Persian and Arabic-Indic digits → Latin. */
	public static function latin_digits( string $value ): string {
		return strtr(
			$value,
			array_combine(
				array( '۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹', '٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩' ),
				array( '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9' )
			)
		);
	}

	/** @return array<string, float> */
	public static function stored( int $post_id ): array {
		$value = get_post_meta( $post_id, self::META_MEASUREMENTS, true );
		$data  = is_string( $value ) ? json_decode( $value, true ) : $value;
		return is_array( $data ) ? array_map( 'floatval', $data ) : array();
	}

	private function fields( string $name_prefix, int $post_id, array $keys ): void {
		$values = self::stored( $post_id );
		echo '<div class="faic-measurements"><p><strong>' . esc_html__( 'ابعاد لباس (سانتی‌متر)', 'fashion-ai-connector' ) . '</strong></p>';
		foreach ( $keys as $key => $label ) {
			printf(
				'<p class="form-field form-row form-row-first"><label>%1$s</label><input type="text" inputmode="decimal" name="%2$s[%3$s]" value="%4$s" /></p>',
				esc_html( $label ),
				esc_attr( $name_prefix ),
				esc_attr( $key ),
				isset( $values[ $key ] ) ? esc_attr( (string) $values[ $key ] ) : ''
			);
		}
		echo '</div>';
	}

	/**
	 * @param int     $loop           Variation index.
	 * @param array   $variation_data Unused.
	 * @param WP_Post $variation      The variation post.
	 */
	public function variation_fields( $loop, $variation_data, $variation ): void {
		$keys = $this->keys_for( (int) $variation->post_parent );
		if ( empty( $keys ) ) {
			echo '<p class="description">' . esc_html__( 'برای ثبت ابعاد، اول دسته این محصول را در «Fashion AI ← نگاشت دسته‌ها» نگاشت کنید.', 'fashion-ai-connector' ) . '</p>';
			return;
		}
		$this->fields( 'faic_measurements[' . (int) $loop . ']', (int) $variation->ID, $keys );
	}

	public function save_variation( $variation_id, $loop ): void {
		// Nonce: WooCommerce checks save-variations before this hook runs.
		// phpcs:ignore WordPress.Security.NonceVerification.Missing
		$all = isset( $_POST['faic_measurements'] ) && is_array( $_POST['faic_measurements'] ) ? wp_unslash( $_POST['faic_measurements'] ) : array();
		if ( ! isset( $all[ $loop ] ) || ! is_array( $all[ $loop ] ) ) {
			return;
		}
		$keys = $this->keys_for( (int) wp_get_post_parent_id( (int) $variation_id ) );
		$this->store( (int) $variation_id, self::sanitize( $all[ $loop ], $keys ) );
	}

	public function product_fields(): void {
		global $post;
		$product_id = (int) ( $post->ID ?? 0 );
		echo '<div class="options_group show_if_simple show_if_variable">';
		woocommerce_wp_text_input(
			array(
				'id'                => self::META_MODEL_HEIGHT,
				'label'             => __( 'قد مدل در عکس (سانتی‌متر)', 'fashion-ai-connector' ),
				'type'              => 'number',
				'custom_attributes' => array( 'min' => '100', 'max' => '220', 'step' => '1' ),
				'value'             => (string) get_post_meta( $product_id, self::META_MODEL_HEIGHT, true ),
			)
		);
		$keys = $this->keys_for( $product_id );
		if ( ! empty( $keys ) ) {
			echo '<div class="show_if_simple">';
			$this->fields( 'faic_simple_measurements', $product_id, $keys );
			echo '</div>';
		}
		echo '</div>';
	}

	/** @param WC_Product $product */
	public function save_product( $product ): void {
		// phpcs:disable WordPress.Security.NonceVerification.Missing -- WooCommerce verified the product form.
		$height = isset( $_POST[ self::META_MODEL_HEIGHT ] ) ? absint( wp_unslash( $_POST[ self::META_MODEL_HEIGHT ] ) ) : 0;
		$product->update_meta_data( self::META_MODEL_HEIGHT, $height >= 100 && $height <= 220 ? (string) $height : '' );
		if ( isset( $_POST['faic_simple_measurements'] ) && is_array( $_POST['faic_simple_measurements'] ) ) {
			$values = self::sanitize( wp_unslash( $_POST['faic_simple_measurements'] ), $this->keys_for( (int) $product->get_id() ) );
			$product->update_meta_data( self::META_MEASUREMENTS, wp_json_encode( $values ) );
		}
		// phpcs:enable
	}

	/** @param array<string, float> $values */
	private function store( int $post_id, array $values ): void {
		update_post_meta( $post_id, self::META_MEASUREMENTS, wp_json_encode( $values ) );
	}
}
