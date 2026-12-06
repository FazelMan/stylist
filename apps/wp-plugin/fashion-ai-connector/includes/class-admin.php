<?php
/**
 * wp-admin screens (M1.10 plugin items 1, 3, 7): connect, status and full sync, category
 * mapping with suggestions, and the product list bulk action that opens the platform's review
 * grid.
 *
 * @package FashionAiConnector
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

class FAIC_Admin {

	public const PAGE = 'fashion-ai-connector';

	public function __construct( private FAIC_Settings $settings, private FAIC_Api $api ) {}

	public function register(): void {
		add_action( 'admin_menu', array( $this, 'menu' ) );
		add_action( 'admin_post_faic_connect', array( $this, 'connect' ) );
		add_action( 'admin_post_faic_disconnect', array( $this, 'disconnect' ) );
		add_action( 'admin_post_faic_sync', array( $this, 'sync' ) );
		add_action( 'admin_post_faic_save_maps', array( $this, 'save_maps' ) );
		add_action( 'admin_post_faic_options', array( $this, 'save_options' ) );
		add_filter( 'bulk_actions-edit-product', array( $this, 'bulk_actions' ) );
		add_filter( 'handle_bulk_actions-edit-product', array( $this, 'handle_bulk' ), 10, 3 );
	}

	public function menu(): void {
		add_submenu_page(
			'woocommerce',
			__( 'Fashion AI', 'fashion-ai-connector' ),
			__( 'Fashion AI', 'fashion-ai-connector' ),
			'manage_woocommerce',
			self::PAGE,
			array( $this, 'render' )
		);
	}

	private function page_url( array $args = array() ): string {
		return add_query_arg( array_merge( array( 'page' => self::PAGE ), $args ), admin_url( 'admin.php' ) );
	}

	private function guard( string $action ): void {
		if ( ! current_user_can( 'manage_woocommerce' ) ) {
			wp_die( esc_html__( 'دسترسی ندارید.', 'fashion-ai-connector' ), 403 );
		}
		check_admin_referer( $action );
	}

	private function back( array $args ): void {
		wp_safe_redirect( $this->page_url( $args ) );
		exit;
	}

	/** wc-auth URL that issues read_write keys and posts them to the platform (Q193). */
	public function authorize_url( string $code ): string {
		$callback = $this->settings->platform_url() . FAIC_Api::BASE . '/callback?site=' . rawurlencode( untrailingslashit( home_url() ) );
		return add_query_arg(
			array(
				'app_name'     => rawurlencode( 'Fashion AI' ),
				'scope'        => 'read_write',
				'user_id'      => rawurlencode( $code ),
				'return_url'   => rawurlencode( $this->page_url( array( 'faic_msg' => 'returned' ) ) ),
				'callback_url' => rawurlencode( $callback ),
			),
			home_url( '/wc-auth/v1/authorize' )
		);
	}

	/** The seller's pairing code: 8 letters and digits, typed in any case. */
	public static function clean_code( string $raw ): string {
		$code = strtoupper( preg_replace( '/[^A-Za-z0-9]/', '', FAIC_Measurements::latin_digits( $raw ) ) ?? '' );
		return 8 === strlen( $code ) ? $code : '';
	}

	public function connect(): void {
		$this->guard( 'faic_connect' );
		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- checked in guard().
		$code = self::clean_code( isset( $_POST['code'] ) ? sanitize_text_field( wp_unslash( $_POST['code'] ) ) : '' );
		if ( '' === $code ) {
			$this->back( array( 'faic_msg' => 'bad_code' ) );
		}
		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- checked in guard().
		$platform = isset( $_POST['platform_url'] ) ? esc_url_raw( wp_unslash( $_POST['platform_url'] ) ) : '';
		if ( '' !== $platform && FAIC_Handshake::is_http_url( $platform ) ) {
			$this->settings->set_platform_url( $platform );
		}
		$this->settings->start_pairing();
		// wc-auth lives on this site: a safe redirect.
		wp_safe_redirect( $this->authorize_url( $code ) );
		exit;
	}

	public function disconnect(): void {
		$this->guard( 'faic_disconnect' );
		$this->settings->forget();
		$this->back( array( 'faic_msg' => 'disconnected' ) );
	}

	public function sync(): void {
		$this->guard( 'faic_sync' );
		try {
			$this->api->sync();
			delete_transient( 'faic_status' );
			$this->back( array( 'faic_msg' => 'sync_started' ) );
		} catch ( FAIC_Api_Error $e ) {
			$this->back( array( 'faic_msg' => 'error', 'faic_code' => $e->error_code ) );
		}
	}

	public function save_options(): void {
		$this->guard( 'faic_options' );
		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- checked in guard().
		update_option( FAIC_Settings::OPTION_AUTOINSERT, isset( $_POST['auto_insert'] ) ? 'yes' : 'no', true );
		$this->back( array( 'faic_msg' => 'saved' ) );
	}

	/**
	 * @param array<string, mixed>          $posted  wooCategoryId => platform category id ('' = none).
	 * @param array<int|string, string>     $names   wooCategoryId => name.
	 * @param array<string, string>         $current wooCategoryId => mapped id.
	 * @return list<array{wooCategoryId: string, wooName: string, categoryId: ?string}>
	 */
	public static function map_changes( array $posted, array $names, array $current ): array {
		$out = array();
		foreach ( $names as $woo_id => $name ) {
			$woo_id = (string) $woo_id;
			$value  = isset( $posted[ $woo_id ] ) ? sanitize_text_field( (string) $posted[ $woo_id ] ) : '';
			$value  = '' === $value ? null : $value;
			if ( ( $current[ $woo_id ] ?? null ) === $value ) {
				continue;
			}
			$out[] = array( 'wooCategoryId' => $woo_id, 'wooName' => mb_substr( $name, 0, 200 ), 'categoryId' => $value );
		}
		return $out;
	}

	public function save_maps(): void {
		$this->guard( 'faic_save_maps' );
		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- checked in guard().
		$posted = isset( $_POST['map'] ) && is_array( $_POST['map'] ) ? wp_unslash( $_POST['map'] ) : array();
		$data   = $this->api->cached_categories( true ) ?? array();
		$changes = self::map_changes( $posted, $this->woo_categories(), $this->current_maps( $data ) );
		try {
			if ( ! empty( $changes ) ) {
				$this->api->put_maps( $changes );
			}
			delete_transient( 'faic_categories' );
			$this->back( array( 'tab' => 'categories', 'faic_msg' => 'saved' ) );
		} catch ( FAIC_Api_Error $e ) {
			$this->back( array( 'tab' => 'categories', 'faic_msg' => 'error', 'faic_code' => $e->error_code ) );
		}
	}

	/** @return array<string, string> wooCategoryId => name */
	private function woo_categories(): array {
		$terms = get_terms( array( 'taxonomy' => 'product_cat', 'hide_empty' => false ) );
		$out   = array();
		if ( is_array( $terms ) ) {
			foreach ( $terms as $term ) {
				$out[ (string) $term->term_id ] = $term->name;
			}
		}
		return $out;
	}

	/** @return array<string, string> */
	private function current_maps( array $data ): array {
		$out = array();
		foreach ( (array) ( $data['maps'] ?? array() ) as $m ) {
			$out[ (string) $m['wooCategoryId'] ] = (string) $m['categoryId'];
		}
		return $out;
	}

	/** @param array<string, string> $actions */
	public function bulk_actions( array $actions ): array {
		if ( $this->settings->is_connected() ) {
			$actions['faic_photoshoot'] = __( 'عکاسی مجازی برای محصولات انتخاب‌شده', 'fashion-ai-connector' );
		}
		return $actions;
	}

	/**
	 * Opens the platform's review grid with the selected products (by their WooCommerce ids).
	 *
	 * @param string $redirect Default redirect.
	 * @param string $action   Bulk action.
	 * @param int[]  $ids      Selected products.
	 */
	public function handle_bulk( $redirect, $action, $ids ) {
		if ( 'faic_photoshoot' !== $action || empty( $ids ) ) {
			return $redirect;
		}
		$status = $this->api->cached_status();
		$panel  = is_array( $status ) && isset( $status['panelUrl'] ) ? (string) $status['panelUrl'] : '';
		if ( '' === $panel ) {
			return add_query_arg( 'faic_msg', 'unreachable', $redirect );
		}
		$ids = array_slice( array_map( 'absint', $ids ), 0, 50 );
		// The platform is another host: allow exactly it for this redirect.
		$host = wp_parse_url( $panel, PHP_URL_HOST );
		add_filter(
			'allowed_redirect_hosts',
			static function ( array $hosts ) use ( $host ): array {
				$hosts[] = (string) $host;
				return $hosts;
			}
		);
		return $panel . '/photoshoot?wooIds=' . implode( ',', $ids );
	}

	private function message(): void {
		// phpcs:disable WordPress.Security.NonceVerification.Recommended -- display only.
		$msg  = isset( $_GET['faic_msg'] ) ? sanitize_key( wp_unslash( $_GET['faic_msg'] ) ) : '';
		$code = isset( $_GET['faic_code'] ) ? sanitize_text_field( wp_unslash( $_GET['faic_code'] ) ) : '';
		// phpcs:enable
		$texts = array(
			'bad_code'     => array( 'error', __( 'کد اتصال باید ۸ حرف و رقم باشد؛ آن را از پنل فروشنده بگیرید.', 'fashion-ai-connector' ) ),
			'returned'     => array( 'info', __( 'اگر اجازه دسترسی را تأیید کردید، اتصال تا چند ثانیه دیگر کامل می‌شود.', 'fashion-ai-connector' ) ),
			'disconnected' => array( 'success', __( 'اتصال در این سایت حذف شد. برای قطع کامل، در پنل فروشنده هم «قطع اتصال» را بزنید.', 'fashion-ai-connector' ) ),
			'sync_started' => array( 'success', __( 'همگام‌سازی کامل شروع شد.', 'fashion-ai-connector' ) ),
			'saved'        => array( 'success', __( 'ذخیره شد.', 'fashion-ai-connector' ) ),
			'unreachable'  => array( 'error', __( 'ارتباط با پلتفرم برقرار نشد.', 'fashion-ai-connector' ) ),
			'error'        => array( 'error', __( 'خطا از پلتفرم:', 'fashion-ai-connector' ) . ' ' . $code ),
		);
		if ( isset( $texts[ $msg ] ) ) {
			printf( '<div class="notice notice-%1$s"><p>%2$s</p></div>', esc_attr( $texts[ $msg ][0] ), esc_html( $texts[ $msg ][1] ) );
		}
	}

	public function render(): void {
		if ( ! current_user_can( 'manage_woocommerce' ) ) {
			return;
		}
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- tab switch only.
		$tab = isset( $_GET['tab'] ) && 'categories' === $_GET['tab'] ? 'categories' : 'status';
		echo '<div class="wrap" dir="rtl"><h1>' . esc_html__( 'Fashion AI', 'fashion-ai-connector' ) . '</h1>';
		$this->message();
		printf(
			'<nav class="nav-tab-wrapper"><a class="nav-tab %1$s" href="%2$s">%3$s</a><a class="nav-tab %4$s" href="%5$s">%6$s</a></nav>',
			'status' === $tab ? 'nav-tab-active' : '',
			esc_url( $this->page_url() ),
			esc_html__( 'اتصال و وضعیت', 'fashion-ai-connector' ),
			'categories' === $tab ? 'nav-tab-active' : '',
			esc_url( $this->page_url( array( 'tab' => 'categories' ) ) ),
			esc_html__( 'نگاشت دسته‌ها', 'fashion-ai-connector' )
		);
		if ( 'categories' === $tab ) {
			$this->render_categories();
		} else {
			$this->render_status();
		}
		echo '</div>';
	}

	private function form_start( string $action ): void {
		printf( '<form method="post" action="%s">', esc_url( admin_url( 'admin-post.php' ) ) );
		printf( '<input type="hidden" name="action" value="%s" />', esc_attr( $action ) );
		wp_nonce_field( $action );
	}

	private function render_status(): void {
		if ( ! $this->settings->is_connected() ) {
			echo '<h2>' . esc_html__( 'اتصال به پلتفرم', 'fashion-ai-connector' ) . '</h2>';
			echo '<p>' . esc_html__( 'در پنل فروشنده، بخش «اتصال ووکامرس»، یک کد اتصال بسازید و اینجا وارد کنید. سپس ووکامرس برای صدور کلید دسترسی (خواندن و نوشتن) از شما تأیید می‌گیرد.', 'fashion-ai-connector' ) . '</p>';
			$this->form_start( 'faic_connect' );
			printf(
				'<table class="form-table"><tr><th><label for="faic-code">%1$s</label></th><td><input id="faic-code" name="code" class="regular-text" autocomplete="off" required /></td></tr><tr><th><label for="faic-platform">%2$s</label></th><td><input id="faic-platform" name="platform_url" type="url" class="regular-text" dir="ltr" value="%3$s" /></td></tr></table>',
				esc_html__( 'کد اتصال', 'fashion-ai-connector' ),
				esc_html__( 'نشانی پلتفرم', 'fashion-ai-connector' ),
				esc_attr( $this->settings->platform_url() )
			);
			submit_button( __( 'اتصال به پلتفرم', 'fashion-ai-connector' ) );
			echo '</form>';
			return;
		}
		$status = $this->api->cached_status( true );
		echo '<h2>' . esc_html__( 'وضعیت', 'fashion-ai-connector' ) . '</h2>';
		if ( null === $status ) {
			echo '<p class="notice notice-error inline">' . esc_html__( 'ارتباط با پلتفرم برقرار نشد.', 'fashion-ai-connector' ) . '</p>';
		} else {
			$conn = (array) ( $status['connection'] ?? array() );
			$run  = (array) ( $conn['lastRun'] ?? array() );
			echo '<table class="widefat striped" style="max-width:640px"><tbody>';
			$rows = array(
				__( 'فروشگاه', 'fashion-ai-connector' )               => (string) ( $status['shop']['name'] ?? '' ),
				__( 'وضعیت اتصال', 'fashion-ai-connector' )           => (string) ( $conn['status'] ?? '' ),
				__( 'آخرین همگام‌سازی موفق', 'fashion-ai-connector' ) => self::date( $conn['lastSyncAt'] ?? null ),
				__( 'آخرین خطا', 'fashion-ai-connector' )             => (string) ( $conn['lastError'] ?? '—' ),
				__( 'آخرین اجرا', 'fashion-ai-connector' )            => isset( $run['status'] ) ? $run['status'] . ' — ' . self::counts( (array) ( $run['counts'] ?? array() ) ) : '—',
				__( 'موجودی اعتبار', 'fashion-ai-connector' )         => number_format_i18n( (int) ( $status['balance'] ?? 0 ) ),
			);
			foreach ( $rows as $label => $value ) {
				printf( '<tr><th>%1$s</th><td>%2$s</td></tr>', esc_html( $label ), esc_html( $value ) );
			}
			echo '</tbody></table>';
		}
		$this->form_start( 'faic_sync' );
		submit_button( __( 'همگام‌سازی کامل', 'fashion-ai-connector' ), 'primary', 'submit', false );
		echo '</form><hr />';
		$this->form_start( 'faic_options' );
		printf(
			'<p><label><input type="checkbox" name="auto_insert" %1$s /> %2$s</label></p><p class="description">%3$s</p>',
			checked( $this->settings->auto_insert(), true, false ),
			esc_html__( 'جدول سایز را خودکار زیر دکمه افزودن به سبد نشان بده', 'fashion-ai-connector' ),
			esc_html__( 'یا از شورت‌کد [fashion_ai_size_table] استفاده کنید.', 'fashion-ai-connector' )
		);
		submit_button( __( 'ذخیره', 'fashion-ai-connector' ), 'secondary', 'submit', false );
		echo '</form><hr />';
		$this->form_start( 'faic_disconnect' );
		submit_button( __( 'حذف اتصال در این سایت', 'fashion-ai-connector' ), 'delete', 'submit', false );
		echo '</form>';
	}

	private static function date( $iso ): string {
		if ( ! is_string( $iso ) || '' === $iso ) {
			return '—';
		}
		$ts = strtotime( $iso );
		return false === $ts ? '—' : wp_date( get_option( 'date_format' ) . ' ' . get_option( 'time_format' ), $ts );
	}

	/** @param array<string, int> $counts */
	private static function counts( array $counts ): string {
		$labels = array(
			'created'   => __( 'جدید', 'fashion-ai-connector' ),
			'updated'   => __( 'به‌روز', 'fashion-ai-connector' ),
			'unmapped'  => __( 'بدون نگاشت دسته', 'fashion-ai-connector' ),
			'failed'    => __( 'ناموفق', 'fashion-ai-connector' ),
			'archived'  => __( 'بایگانی', 'fashion-ai-connector' ),
		);
		$parts = array();
		foreach ( $labels as $key => $label ) {
			if ( ! empty( $counts[ $key ] ) ) {
				$parts[] = $label . ': ' . number_format_i18n( (int) $counts[ $key ] );
			}
		}
		return implode( '، ', $parts );
	}

	private function render_categories(): void {
		if ( ! $this->settings->is_connected() ) {
			echo '<p>' . esc_html__( 'اول به پلتفرم وصل شوید.', 'fashion-ai-connector' ) . '</p>';
			return;
		}
		$data = $this->api->cached_categories( true );
		if ( null === $data ) {
			echo '<p class="notice notice-error inline">' . esc_html__( 'ارتباط با پلتفرم برقرار نشد.', 'fashion-ai-connector' ) . '</p>';
			return;
		}
		$woo     = $this->woo_categories();
		$current = $this->current_maps( $data );
		$unmapped = array();
		foreach ( $woo as $id => $name ) {
			if ( ! isset( $current[ $id ] ) ) {
				$unmapped[] = array( 'id' => (string) $id, 'name' => $name );
			}
		}
		$suggested = array();
		if ( ! empty( $unmapped ) ) {
			try {
				foreach ( (array) ( $this->api->suggest( array_slice( $unmapped, 0, 1000 ) )['suggestions'] ?? array() ) as $s ) {
					if ( ! empty( $s['categoryId'] ) ) {
						$suggested[ (string) $s['wooCategoryId'] ] = (string) $s['categoryId'];
					}
				}
			} catch ( FAIC_Api_Error $e ) {
				$suggested = array();
			}
		}
		echo '<p>' . esc_html__( 'هر دسته فروشگاه را به دقیق‌ترین دسته پلتفرم نگاشت کنید. محصولات دسته‌های بدون نگاشت همگام نمی‌شوند. پیشنهادها فقط پیش‌فرض‌اند و با ذخیره شما ثبت می‌شوند.', 'fashion-ai-connector' ) . '</p>';
		$this->form_start( 'faic_save_maps' );
		echo '<table class="widefat striped" style="max-width:800px"><thead><tr><th>' . esc_html__( 'دسته فروشگاه', 'fashion-ai-connector' ) . '</th><th>' . esc_html__( 'دسته پلتفرم', 'fashion-ai-connector' ) . '</th></tr></thead><tbody>';
		foreach ( $woo as $id => $name ) {
			$selected = $current[ $id ] ?? ( $suggested[ $id ] ?? '' );
			printf( '<tr><td>%1$s%2$s</td><td><select name="map[%3$s]"><option value="">—</option>', esc_html( $name ), isset( $current[ $id ] ) || '' === $selected ? '' : ' <em>(' . esc_html__( 'پیشنهاد', 'fashion-ai-connector' ) . ')</em>', esc_attr( $id ) );
			foreach ( (array) $data['categories'] as $c ) {
				if ( empty( $c['isLeaf'] ) ) {
					continue;
				}
				printf( '<option value="%1$s" %2$s>%3$s</option>', esc_attr( (string) $c['id'] ), selected( $selected, (string) $c['id'], false ), esc_html( (string) $c['nameFa'] ) );
			}
			echo '</select></td></tr>';
		}
		echo '</tbody></table>';
		submit_button( __( 'ذخیره نگاشت', 'fashion-ai-connector' ) );
		echo '</form>';
	}
}
