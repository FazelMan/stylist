<?php
/**
 * Product page (M1.10 plugin item 5): the size table from the seller's own measurements and the
 * try-on button. Nothing here calls the platform while the page renders (acceptance: no more
 * than 50 ms added): the table is built from product meta, the labels from a local option, and
 * the try-on script is loaded only after a click (defer, lazy, from the platform's domain).
 *
 * @package FashionAiConnector
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

class FAIC_Frontend {

	public function __construct( private FAIC_Settings $settings ) {}

	public function register(): void {
		add_shortcode( 'fashion_ai_size_table', array( $this, 'size_table_shortcode' ) );
		add_shortcode( 'fashion_ai_tryon', array( $this, 'tryon_shortcode' ) );
		if ( $this->settings->auto_insert() ) {
			add_action( 'woocommerce_after_add_to_cart_form', array( $this, 'auto_insert' ) );
		}
	}

	public function auto_insert(): void {
		echo $this->size_table_shortcode( array() ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped in size_table().
	}

	/** @param array<string, string>|string $atts */
	public function size_table_shortcode( $atts ): string {
		$atts       = shortcode_atts( array( 'product' => '' ), is_array( $atts ) ? $atts : array() );
		$product_id = '' !== $atts['product'] ? absint( $atts['product'] ) : (int) get_the_ID();
		$product    = $product_id > 0 ? wc_get_product( $product_id ) : null;
		if ( ! $product ) {
			return '';
		}
		$rows = self::rows( $product );
		$labels = (array) get_option( 'faic_measurement_labels', array() );
		return self::size_table( $rows, $labels );
	}

	/**
	 * size => measurements, from each variation (or the simple product).
	 *
	 * @return array<string, array<string, float>>
	 */
	public static function rows( $product ): array {
		$rows = array();
		if ( $product->is_type( 'variable' ) ) {
			foreach ( $product->get_children() as $child_id ) {
				$variation = wc_get_product( $child_id );
				if ( ! $variation ) {
					continue;
				}
				$size = '';
				foreach ( $variation->get_attributes() as $name => $value ) {
					if ( in_array( strtolower( urldecode( (string) $name ) ), array( 'size', 'pa_size', 'سایز', 'pa_سایز', 'اندازه', 'pa_اندازه' ), true ) ) {
						$size = (string) $value;
					}
				}
				$values = FAIC_Measurements::stored( (int) $child_id );
				if ( '' !== $size && ! empty( $values ) && ! isset( $rows[ $size ] ) ) {
					$rows[ $size ] = $values;
				}
			}
		} else {
			$values = FAIC_Measurements::stored( (int) $product->get_id() );
			if ( ! empty( $values ) ) {
				$rows[ (string) ( FAIC_Photoshoot::sizes( $product )[0] ?? 'FREE' ) ] = $values;
			}
		}
		return $rows;
	}

	/**
	 * @param array<string, array<string, float>> $rows
	 * @param array<string, string>               $labels
	 */
	public static function size_table( array $rows, array $labels ): string {
		if ( empty( $rows ) ) {
			return '';
		}
		$keys = array();
		foreach ( $rows as $values ) {
			foreach ( array_keys( $values ) as $key ) {
				$keys[ $key ] = true;
			}
		}
		$html  = '<div class="faic-size-table" dir="rtl"><table><caption>' . esc_html__( 'جدول ابعاد لباس (سانتی‌متر)', 'fashion-ai-connector' ) . '</caption><thead><tr><th>' . esc_html__( 'سایز', 'fashion-ai-connector' ) . '</th>';
		foreach ( array_keys( $keys ) as $key ) {
			$html .= '<th>' . esc_html( (string) ( $labels[ $key ] ?? $key ) ) . '</th>';
		}
		$html .= '</tr></thead><tbody>';
		foreach ( $rows as $size => $values ) {
			$html .= '<tr><th>' . esc_html( (string) $size ) . '</th>';
			foreach ( array_keys( $keys ) as $key ) {
				$html .= '<td>' . ( isset( $values[ $key ] ) ? esc_html( number_format_i18n( $values[ $key ], 1 ) ) : '—' ) . '</td>';
			}
			$html .= '</tr>';
		}
		return $html . '</tbody></table></div>';
	}

	/**
	 * Try-on button (enabled by the platform once M1.9 is on for the shop). The widget script is
	 * injected after the click only, with defer, and opens its sheet in an iframe.
	 */
	public function tryon_shortcode(): string {
		if ( 'yes' !== get_option( 'faic_tryon_enabled', 'no' ) || ! $this->settings->is_connected() ) {
			return '';
		}
		$product_id = (int) get_the_ID();
		$src        = $this->settings->platform_url() . '/v1/public/widget/tryon.js';
		return sprintf(
			'<button type="button" class="button faic-tryon" data-product="%1$s" data-connection="%2$s" onclick="%3$s">%4$s</button>',
			esc_attr( (string) $product_id ),
			esc_attr( $this->settings->connection_id() ),
			esc_attr( "if(!window.faicTryon){var s=document.createElement('script');s.src=" . wp_json_encode( $src ) . ";s.defer=true;s.onload=function(){window.faicTryon&&window.faicTryon.open(this)}.bind(this);document.head.appendChild(s);}else{window.faicTryon.open(this)}" ),
			esc_html__( 'پرو مجازی', 'fashion-ai-connector' )
		);
	}
}
