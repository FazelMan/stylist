<?php
/**
 * The brand's size tables (ADR 0076). WooCommerce → «جدول سایز»: upload the brand's Excel (or
 * CSV); the platform parses it (one parser for the panel and the plugin) and answers each table
 * with its item code and flat values. The plugin matches a code to its own products (a code-shaped
 * word in the title, else the start of a SKU), shows a preview, and on «ثبت» writes:
 *   - fai_size_chart on the product: the table exactly as the brand wrote it (shown on the product
 *     page in a «جدول سایز» tab), and
 *   - fai_measurements on each variation of a size the table has: flat values merged into what is
 *     already there (circumferences halved by the platform).
 * Both are product meta, so the regular sync carries them to the platform. A garment without a
 * table gets a warning on its edit screen.
 *
 * @package FashionAiConnector
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

class FAIC_Size_Charts {

	public const PAGE      = 'faic-size-charts';
	public const META      = 'fai_size_chart';
	public const MAX_BYTES = 1000000;
	/** Matches shown per code; a code naming more products than this is not an item code. */
	private const MAX_MATCHES = 50;
	private const SIZE_NAMES  = array( 'size', 'pa_size', 'سایز', 'pa_سایز', 'اندازه', 'pa_اندازه' );

	public function __construct( private FAIC_Settings $settings, private FAIC_Api $api ) {}

	public function register(): void {
		add_action( 'admin_menu', array( $this, 'menu' ) );
		add_action( 'admin_post_faic_size_charts_preview', array( $this, 'preview' ) );
		add_action( 'admin_post_faic_size_charts_apply', array( $this, 'apply' ) );
		add_action( 'admin_notices', array( $this, 'missing_notice' ) );
		add_filter( 'woocommerce_product_tabs', array( $this, 'product_tab' ) );
	}

	// ---------- pure helpers (unit-tested) ----------

	/** Item codes in a product title («سویشرت زنانه A548» → A548), upper-case. */
	public static function codes_in_title( string $title ): array {
		$words = preg_split( '/[^A-Z0-9]+/', strtoupper( FAIC_Measurements::latin_digits( $title ) ) );
		$codes = array();
		foreach ( (array) $words as $w ) {
			if ( preg_match( '/^[A-Z]{1,2}\d{3,5}$/', (string) $w ) ) {
				$codes[ (string) $w ] = true;
			}
		}
		return array_keys( $codes );
	}

	/** A SKU belongs to a code when it starts with it and no letter follows (D274-M, D2740408). */
	public static function sku_matches( string $sku, string $code ): bool {
		$s = strtoupper( trim( FAIC_Measurements::latin_digits( $sku ) ) );
		return '' !== $code && str_starts_with( $s, $code ) && ! preg_match( '/^[A-Z]/', substr( $s, strlen( $code ) ) );
	}

	/**
	 * Table parts a platform category takes: TOP for tops and outerwear, BOTTOM for bottoms, both
	 * for a set or a one-piece; none for anything else.
	 *
	 * @return list<string>
	 */
	public static function parts_for( ?string $category ): array {
		if ( null === $category ) {
			return array();
		}
		$root = explode( '.', $category )[0];
		$leaf = explode( '.', $category )[1] ?? '';
		if ( 'top' === $root || 'outer' === $root || ( 'kids' === $root && 'top' === $leaf ) ) {
			return array( 'TOP' );
		}
		if ( 'bottom' === $root || ( 'kids' === $root && 'bottom' === $leaf ) ) {
			return array( 'BOTTOM' );
		}
		if ( 'set' === $root || 'one' === $root ) {
			return array( 'TOP', 'BOTTOM' );
		}
		return array();
	}

	/** @param array<string, mixed> $table */
	public static function table_fits( array $table, array $parts ): bool {
		$part = $table['part'] ?? null;
		return ! empty( $parts ) && ( null === $part || in_array( $part, $parts, true ) );
	}

	/** One spelling per size: «xxl» → 2XL, «فری سایز» → FREE, Persian digits → Latin. */
	public static function size_key( string $size ): string {
		$s = strtoupper( preg_replace( '/\s+/u', '', FAIC_Measurements::latin_digits( trim( $size ) ) ) ?? '' );
		if ( str_starts_with( $s, 'فری' ) || 'FREE' === $s || 'FREESIZE' === $s ) {
			return 'FREE';
		}
		if ( preg_match( '/^(X{2,})(S|L)$/', $s, $m ) ) {
			return strlen( $m[1] ) . 'X' . $m[2];
		}
		return $s;
	}

	/**
	 * Flat values of one size for the given keys (key => cm), from the platform's answer.
	 *
	 * @param list<array{size: string, key: string, valueCm: float|int}> $flat
	 * @param array<string, string>                                      $keys key => label
	 * @return array<string, float>
	 */
	public static function flat_for_size( array $flat, string $size, array $keys ): array {
		$out = array();
		foreach ( $flat as $m ) {
			if ( self::size_key( (string) $m['size'] ) === self::size_key( $size ) && isset( $keys[ (string) $m['key'] ] ) ) {
				$cm = round( (float) $m['valueCm'], 1 );
				if ( $cm > 0 && $cm <= FAIC_Measurements::MAX_CM ) {
					$out[ (string) $m['key'] ] = $cm;
				}
			}
		}
		return $out;
	}

	/**
	 * A stored chart read back; null when it is not the shape the platform sent.
	 *
	 * @return array<string, mixed>|null
	 */
	public static function read_chart( $value ): ?array {
		$data = is_string( $value ) ? json_decode( $value, true ) : $value;
		if ( ! is_array( $data ) || ! isset( $data['tables'] ) || ! is_array( $data['tables'] ) || empty( $data['tables'] ) ) {
			return null;
		}
		foreach ( $data['tables'] as $t ) {
			if ( ! is_array( $t ) || ! isset( $t['columns'], $t['rows'] ) || ! is_array( $t['columns'] ) || ! is_array( $t['rows'] ) ) {
				return null;
			}
		}
		return $data;
	}

	/** The brand's tables as HTML (every value escaped). @param array<string, mixed> $chart */
	public static function render_chart( array $chart ): string {
		$fits = array(
			'SLIM'      => __( 'جذب', 'fashion-ai-connector' ),
			'REGULAR'   => __( 'معمولی', 'fashion-ai-connector' ),
			'RELAXED'   => __( 'راحت', 'fashion-ai-connector' ),
			'OVERSIZED' => __( 'اورسایز', 'fashion-ai-connector' ),
		);
		$html = '<div class="faic-size-chart" dir="rtl">';
		foreach ( (array) ( $chart['tables'] ?? array() ) as $t ) {
			$title = (string) ( $t['title'] ?? '' );
			if ( '' === $title ) {
				$title = 'BOTTOM' === ( $t['part'] ?? '' ) ? __( 'پایین‌تنه', 'fashion-ai-connector' ) : __( 'بالاتنه', 'fashion-ai-connector' );
			}
			$fit   = isset( $t['fit'] ) && isset( $fits[ $t['fit'] ] ) ? ' <small>(' . esc_html( $fits[ $t['fit'] ] ) . ')</small>' : '';
			$html .= '<h4>' . esc_html( $title ) . $fit . '</h4>';
			if ( ! empty( $t['note'] ) ) {
				$html .= '<p>' . esc_html( (string) $t['note'] ) . '</p>';
			}
			$html .= '<table><thead><tr><th>' . esc_html__( 'سایز', 'fashion-ai-connector' ) . '</th>';
			foreach ( (array) $t['columns'] as $c ) {
				$html .= '<th>' . esc_html( (string) ( $c['label'] ?? '' ) ) . '</th>';
			}
			$html .= '</tr></thead><tbody>';
			foreach ( (array) $t['rows'] as $r ) {
				$html .= '<tr><th>' . esc_html( (string) ( $r['size'] ?? '' ) ) . '</th>';
				foreach ( array_keys( (array) $t['columns'] ) as $i ) {
					$html .= '<td>' . esc_html( self::cell( $r['values'][ $i ] ?? null ) ) . '</td>';
				}
				$html .= '</tr>';
			}
			$html .= '</tbody></table>';
		}
		$html .= '<p class="faic-size-chart-hint">' . esc_html__( 'اندازه‌ها به سانتی‌متر و همان‌طور که برند نوشته است؛ «دور» یعنی کل محیط، نه نصف آن.', 'fashion-ai-connector' ) . '</p>';
		return $html . '</div>';
	}

	private static function cell( $v ): string {
		if ( is_array( $v ) && isset( $v['min'], $v['max'] ) ) {
			return number_format_i18n( (float) $v['min'] ) . '–' . number_format_i18n( (float) $v['max'] );
		}
		return is_numeric( $v ) ? number_format_i18n( (float) $v, fmod( (float) $v, 1.0 ) === 0.0 ? 0 : 1 ) : '—';
	}

	// ---------- admin ----------

	public function menu(): void {
		add_submenu_page(
			'woocommerce',
			__( 'جدول سایز', 'fashion-ai-connector' ),
			__( 'جدول سایز', 'fashion-ai-connector' ),
			'manage_woocommerce',
			self::PAGE,
			array( $this, 'render' )
		);
	}

	private function page_url( array $args = array() ): string {
		return add_query_arg( array_merge( array( 'page' => self::PAGE ), $args ), admin_url( 'admin.php' ) );
	}

	private function back( array $args ): void {
		wp_safe_redirect( $this->page_url( $args ) );
		exit;
	}

	private function guard( string $action ): void {
		if ( ! current_user_can( 'manage_woocommerce' ) ) {
			wp_die( esc_html__( 'دسترسی ندارید.', 'fashion-ai-connector' ), 403 );
		}
		check_admin_referer( $action );
	}

	private static function transient_key(): string {
		return 'faic_size_charts_' . get_current_user_id();
	}

	public function preview(): void {
		$this->guard( 'faic_size_charts_preview' );
		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- checked in guard().
		$file = $_FILES['faic_file'] ?? null;
		if ( ! is_array( $file ) || UPLOAD_ERR_OK !== (int) ( $file['error'] ?? UPLOAD_ERR_NO_FILE ) || ! is_uploaded_file( (string) $file['tmp_name'] ) ) {
			$this->back( array( 'faic_msg' => 'no_file' ) );
		}
		if ( (int) $file['size'] > self::MAX_BYTES ) {
			$this->back( array( 'faic_msg' => 'too_large' ) );
		}
		$ext = strtolower( pathinfo( (string) $file['name'], PATHINFO_EXTENSION ) );
		if ( ! in_array( $ext, array( 'xlsx', 'csv' ), true ) ) {
			$this->back( array( 'faic_msg' => 'bad_type' ) );
		}
		$bytes = (string) file_get_contents( (string) $file['tmp_name'] ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- local upload.
		try {
			$parsed = $this->api->parse_size_charts( $bytes );
		} catch ( FAIC_Api_Error $e ) {
			$this->back( array( 'faic_msg' => 'error', 'faic_code' => $e->error_code ) );
		}
		set_transient( self::transient_key(), $parsed, HOUR_IN_SECONDS );
		$this->back( array( 'step' => 'preview' ) );
	}

	public function apply(): void {
		$this->guard( 'faic_size_charts_apply' );
		$parsed = get_transient( self::transient_key() );
		if ( ! is_array( $parsed ) ) {
			$this->back( array( 'faic_msg' => 'expired' ) );
		}
		$by_product = array();
		foreach ( $this->matches( $parsed ) as $item ) {
			foreach ( $item['products'] as $p ) {
				if ( 'READY' === $p['state'] ) {
					$by_product[ $p['id'] ][] = $item['chart'];
				}
			}
		}
		$updated = 0;
		foreach ( $by_product as $product_id => $charts ) {
			if ( $this->write( (int) $product_id, $charts ) ) {
				++$updated;
			}
		}
		delete_transient( self::transient_key() );
		$this->back( array( 'faic_msg' => 'applied', 'faic_count' => $updated ) );
	}

	/**
	 * Every parsed table with the products its code reaches and their state.
	 *
	 * @param array<string, mixed> $parsed The platform's answer.
	 * @return list<array{chart: array<string, mixed>, products: list<array{id: int, title: string, state: string, sizes: list<string>}>}>
	 */
	private function matches( array $parsed ): array {
		$data  = $this->api->cached_categories();
		$data  = is_array( $data ) ? $data : array();
		$cache = array();
		$out   = array();
		foreach ( (array) ( $parsed['charts'] ?? array() ) as $chart ) {
			$code     = (string) ( $chart['code'] ?? '' );
			$products = array();
			foreach ( $this->products_for( $code ) as $product ) {
				$id = (int) $product->get_id();
				if ( ! isset( $cache[ $id ] ) ) {
					$category     = FAIC_Measurements::mapped_category( $data, wc_get_product_term_ids( $id, 'product_cat' ) );
					$cache[ $id ] = array(
						'parts' => self::parts_for( $category ),
						'sizes' => array_map( array( self::class, 'size_key' ), FAIC_Photoshoot::sizes( $product ) ),
					);
				}
				$table_sizes = array_map( static fn ( $r ) => self::size_key( (string) ( $r['size'] ?? '' ) ), (array) ( $chart['table']['rows'] ?? array() ) );
				$matched     = array_values( array_intersect( $table_sizes, $cache[ $id ]['sizes'] ) );
				$state       = ! self::table_fits( (array) $chart['table'], $cache[ $id ]['parts'] ) ? 'PART_MISMATCH' : ( empty( $matched ) ? 'NO_SIZES' : 'READY' );
				$products[]  = array(
					'id'    => $id,
					'title' => (string) $product->get_name(),
					'state' => $state,
					'sizes' => $matched,
				);
			}
			$out[] = array( 'chart' => $chart, 'products' => $products );
		}
		return $out;
	}

	/** Products a code names: a code-shaped word in the title, else a SKU starting with it. */
	private function products_for( string $code ): array {
		global $wpdb;
		if ( ! preg_match( '/^[A-Z]{1,2}\d{3,5}$/', $code ) ) {
			return array();
		}
		$like = '%' . $wpdb->esc_like( $code ) . '%';
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery -- read-only lookup, no cache for a one-off import.
		$by_title = $wpdb->get_col( $wpdb->prepare( "SELECT ID FROM {$wpdb->posts} WHERE post_type = 'product' AND post_status IN ('publish','draft','pending','private') AND post_title LIKE %s LIMIT 200", $like ) );
		$prefix   = $wpdb->esc_like( $code ) . '%';
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery -- as above.
		$by_sku = $wpdb->get_col( $wpdb->prepare( "SELECT DISTINCT IF(p.post_type = 'product_variation', p.post_parent, p.ID) FROM {$wpdb->postmeta} m JOIN {$wpdb->posts} p ON p.ID = m.post_id WHERE m.meta_key = '_sku' AND m.meta_value LIKE %s AND p.post_type IN ('product','product_variation') LIMIT 200", $prefix ) );
		$out    = array();
		foreach ( array_unique( array_map( 'intval', array_merge( (array) $by_title, (array) $by_sku ) ) ) as $id ) {
			$product = wc_get_product( $id );
			if ( ! $product || 'trash' === $product->get_status() ) {
				continue;
			}
			$codes = self::codes_in_title( (string) $product->get_name() );
			$named = ! empty( $codes ) ? in_array( $code, $codes, true ) : $this->sku_named( $product, $code );
			if ( $named ) {
				$out[] = $product;
			}
			if ( count( $out ) >= self::MAX_MATCHES ) {
				break;
			}
		}
		return $out;
	}

	private function sku_named( $product, string $code ): bool {
		if ( self::sku_matches( (string) $product->get_sku(), $code ) ) {
			return true;
		}
		foreach ( $product->is_type( 'variable' ) ? $product->get_children() : array() as $child_id ) {
			$v = wc_get_product( $child_id );
			if ( $v && self::sku_matches( (string) $v->get_sku(), $code ) ) {
				return true;
			}
		}
		return false;
	}

	/** @param list<array<string, mixed>> $charts READY tables of one product. */
	private function write( int $product_id, array $charts ): bool {
		$product = wc_get_product( $product_id );
		if ( ! $product ) {
			return false;
		}
		$keys = ( new FAIC_Measurements( $this->settings, $this->api ) )->keys_for( $product_id );
		$flat = array();
		foreach ( $charts as $c ) {
			$flat = array_merge( $flat, (array) ( $c['flat'] ?? array() ) );
		}
		$chart = array(
			'tables'    => array_slice( array_map( static fn ( $c ) => $c['table'], $charts ), 0, 4 ),
			'code'      => (string) ( $charts[0]['code'] ?? '' ),
			'updatedAt' => gmdate( 'Y-m-d\TH:i:s.000\Z' ),
		);
		if ( $product->is_type( 'variable' ) ) {
			foreach ( $product->get_children() as $child_id ) {
				$variation = wc_get_product( $child_id );
				if ( ! $variation ) {
					continue;
				}
				$size = '';
				foreach ( $variation->get_attributes() as $name => $value ) {
					if ( in_array( strtolower( urldecode( (string) $name ) ), self::SIZE_NAMES, true ) ) {
						$size = (string) $value;
					}
				}
				$this->merge_measurements( $variation, self::flat_for_size( $flat, $size, $keys ) );
			}
		} else {
			$size = (string) ( FAIC_Photoshoot::sizes( $product )[0] ?? 'FREE' );
			$this->merge_measurements( $product, self::flat_for_size( $flat, $size, $keys ) );
		}
		$product->update_meta_data( self::META, (string) wp_json_encode( $chart, JSON_UNESCAPED_UNICODE ) );
		// save() moves date_modified on, so the sync (webhook or full) picks the product up.
		$product->save();
		return true;
	}

	/** @param array<string, float> $values */
	private function merge_measurements( $object, array $values ): void {
		if ( empty( $values ) ) {
			return;
		}
		$current = FAIC_Measurements::stored( (int) $object->get_id() );
		$object->update_meta_data( FAIC_Measurements::META_MEASUREMENTS, (string) wp_json_encode( array_merge( $current, $values ) ) );
		$object->save();
	}

	private function message(): void {
		// phpcs:disable WordPress.Security.NonceVerification.Recommended -- display only.
		$msg   = isset( $_GET['faic_msg'] ) ? sanitize_key( wp_unslash( $_GET['faic_msg'] ) ) : '';
		$code  = isset( $_GET['faic_code'] ) ? sanitize_text_field( wp_unslash( $_GET['faic_code'] ) ) : '';
		$count = isset( $_GET['faic_count'] ) ? absint( $_GET['faic_count'] ) : 0;
		// phpcs:enable
		$texts = array(
			'no_file'   => array( 'error', __( 'فایلی انتخاب نشده است.', 'fashion-ai-connector' ) ),
			'too_large' => array( 'error', __( 'حجم فایل جدول سایز حداکثر ۱ مگابایت است.', 'fashion-ai-connector' ) ),
			'bad_type'  => array( 'error', __( 'فقط فایل اکسل (xlsx) یا CSV پذیرفته می‌شود.', 'fashion-ai-connector' ) ),
			'expired'   => array( 'error', __( 'پیش‌نمایش منقضی شد؛ فایل را دوباره بفرستید.', 'fashion-ai-connector' ) ),
			/* translators: %s: number of products */
			'applied'   => array( 'success', sprintf( __( 'جدول سایز %s محصول ثبت شد و با همگام‌سازی بعدی به پلتفرم می‌رسد.', 'fashion-ai-connector' ), number_format_i18n( $count ) ) ),
			'error'     => array( 'error', __( 'خطا از پلتفرم:', 'fashion-ai-connector' ) . ' ' . $code ),
		);
		if ( isset( $texts[ $msg ] ) ) {
			printf( '<div class="notice notice-%1$s"><p>%2$s</p></div>', esc_attr( $texts[ $msg ][0] ), esc_html( $texts[ $msg ][1] ) );
		}
	}

	public function render(): void {
		if ( ! current_user_can( 'manage_woocommerce' ) ) {
			return;
		}
		echo '<div class="wrap" dir="rtl"><h1>' . esc_html__( 'جدول سایز', 'fashion-ai-connector' ) . '</h1>';
		$this->message();
		if ( ! $this->settings->is_connected() ) {
			echo '<p>' . esc_html__( 'اول افزونه را به پلتفرم وصل کنید (ووکامرس ← Fashion AI).', 'fashion-ai-connector' ) . '</p></div>';
			return;
		}
		echo '<p>' . esc_html__( 'فایل اکسل (xlsx) یا CSV جدول‌های سایز را بفرستید. هر جدول با «کد کار» (مثل D274) به محصولی وصل می‌شود که این کد در عنوانش یا ابتدای SKU آن است. تا «ثبت» نزنید چیزی ذخیره نمی‌شود.', 'fashion-ai-connector' ) . '</p>';
		printf( '<form method="post" enctype="multipart/form-data" action="%s">', esc_url( admin_url( 'admin-post.php' ) ) );
		echo '<input type="hidden" name="action" value="faic_size_charts_preview" />';
		wp_nonce_field( 'faic_size_charts_preview' );
		echo '<input type="file" name="faic_file" accept=".xlsx,.csv" required /> ';
		submit_button( __( 'پیش‌نمایش', 'fashion-ai-connector' ), 'secondary', 'submit', false );
		echo '</form>';

		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- view switch only.
		$parsed = isset( $_GET['step'] ) && 'preview' === $_GET['step'] ? get_transient( self::transient_key() ) : false;
		if ( is_array( $parsed ) ) {
			$this->render_preview( $parsed );
		}
		echo '</div>';
	}

	/** @param array<string, mixed> $parsed */
	private function render_preview( array $parsed ): void {
		$states = array(
			'READY'         => __( 'آماده', 'fashion-ai-connector' ),
			'NO_SIZES'      => __( 'سایز مشترکی ندارد', 'fashion-ai-connector' ),
			'PART_MISMATCH' => __( 'جدول با دستهٔ محصول جور نیست (دسته را در نگاشت دسته‌ها تعیین کنید)', 'fashion-ai-connector' ),
		);
		$ready = array();
		foreach ( $this->matches( $parsed ) as $item ) {
			/* translators: %s: item code */
			echo '<h2>' . esc_html( sprintf( __( 'کد کار %s', 'fashion-ai-connector' ), (string) $item['chart']['code'] ) ) . '</h2>';
			echo self::render_chart( array( 'tables' => array( $item['chart']['table'] ) ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped in render_chart().
			if ( empty( $item['products'] ) ) {
				echo '<p>' . esc_html__( 'هیچ محصولی با این کد پیدا نشد.', 'fashion-ai-connector' ) . '</p>';
				continue;
			}
			echo '<ul>';
			foreach ( $item['products'] as $p ) {
				if ( 'READY' === $p['state'] ) {
					$ready[ $p['id'] ] = true;
				}
				printf(
					'<li><a href="%1$s">%2$s</a> — %3$s</li>',
					esc_url( (string) get_edit_post_link( $p['id'] ) ),
					esc_html( $p['title'] ),
					esc_html( $states[ $p['state'] ] ?? $p['state'] )
				);
			}
			echo '</ul>';
		}
		if ( ! empty( $parsed['issues'] ) ) {
			echo '<p><em>' . esc_html__( 'بخش‌هایی از فایل خوانده نشد (جدول بدون کد کار یا ستون ناشناخته)؛ ستون ناشناخته فقط در جدول نمایشی می‌ماند.', 'fashion-ai-connector' ) . '</em></p>';
		}
		printf( '<form method="post" action="%s">', esc_url( admin_url( 'admin-post.php' ) ) );
		echo '<input type="hidden" name="action" value="faic_size_charts_apply" />';
		wp_nonce_field( 'faic_size_charts_apply' );
		/* translators: %s: number of products */
		submit_button( sprintf( __( 'ثبت برای %s محصول', 'fashion-ai-connector' ), number_format_i18n( count( $ready ) ) ), 'primary', 'submit', false, empty( $ready ) ? array( 'disabled' => 'disabled' ) : array() );
		echo '</form>';
	}

	/** Warning on the edit screen of a garment without the brand's size table. */
	public function missing_notice(): void {
		$screen = function_exists( 'get_current_screen' ) ? get_current_screen() : null;
		if ( ! $screen || 'product' !== $screen->id || ! $this->settings->is_connected() ) {
			return;
		}
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- display only.
		$product_id = isset( $_GET['post'] ) ? absint( $_GET['post'] ) : 0;
		if ( $product_id <= 0 || null !== self::read_chart( get_post_meta( $product_id, self::META, true ) ) ) {
			return;
		}
		$keys = ( new FAIC_Measurements( $this->settings, $this->api ) )->keys_for( $product_id );
		if ( empty( $keys ) ) {
			return;
		}
		printf(
			'<div class="notice notice-warning"><p>%1$s <a href="%2$s">%3$s</a></p></div>',
			esc_html__( 'این محصول جدول سایز ندارد؛ خریدار سخت‌تر سایز انتخاب می‌کند و پرو مجازی تناسب لباس را دقیق نمی‌سنجد.', 'fashion-ai-connector' ),
			esc_url( $this->page_url() ),
			esc_html__( 'ورود جدول سایز از اکسل', 'fashion-ai-connector' )
		);
	}

	/**
	 * «جدول سایز» tab on the product page when the brand's table is stored.
	 *
	 * @param array<string, array<string, mixed>> $tabs
	 * @return array<string, array<string, mixed>>
	 */
	public function product_tab( $tabs ): array {
		$tabs  = is_array( $tabs ) ? $tabs : array();
		$chart = self::read_chart( get_post_meta( (int) get_the_ID(), self::META, true ) );
		if ( null === $chart ) {
			return $tabs;
		}
		$tabs['faic_size_chart'] = array(
			'title'    => __( 'جدول سایز', 'fashion-ai-connector' ),
			'priority' => 25,
			'callback' => static function () use ( $chart ): void {
				echo self::render_chart( $chart ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped in render_chart().
			},
		);
		return $tabs;
	}
}
