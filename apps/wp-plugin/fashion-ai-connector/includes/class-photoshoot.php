<?php
/**
 * «عکاسی مجازی» meta box on the product edit screen (M1.10 plugin item 8): pick front, back and
 * detail photos among the product's images (or add one from the media library to the gallery),
 * spec fields, identity pack and shots, balance and cost; create; follow the status; approve →
 * the images join the product gallery in Shot List order, the featured shot first (pushed by the
 * platform through the REST API). All calls go through admin AJAX with a nonce and edit_post.
 *
 * @package FashionAiConnector
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

class FAIC_Photoshoot {

	public const META_BATCH = '_faic_batch';
	public const NONCE      = 'faic_photoshoot';
	public const ROLES      = array( 'FRONT', 'BACK', 'DETAIL' );
	public const KNITS      = array( 'PLAIN', 'RIB', 'CABLE', 'JACQUARD', 'FLEECE', 'WOVEN', 'OTHER' );
	public const THICKNESS  = array( 'THIN', 'MEDIUM', 'THICK' );

	public function __construct( private FAIC_Settings $settings, private FAIC_Api $api ) {}

	public function register(): void {
		add_action( 'add_meta_boxes_product', array( $this, 'meta_box' ) );
		add_action( 'admin_enqueue_scripts', array( $this, 'assets' ) );
		foreach ( array( 'create', 'batch', 'publish', 'add_gallery' ) as $action ) {
			add_action( 'wp_ajax_faic_ps_' . $action, array( $this, 'ajax_' . $action ) );
		}
	}

	public function meta_box(): void {
		if ( $this->settings->is_connected() ) {
			add_meta_box( 'faic-photoshoot', __( 'عکاسی مجازی', 'fashion-ai-connector' ), array( $this, 'render' ), 'product', 'normal', 'default' );
		}
	}

	public function assets( string $hook ): void {
		if ( ! in_array( $hook, array( 'post.php', 'post-new.php' ), true ) || 'product' !== get_post_type() ) {
			return;
		}
		wp_enqueue_media();
		wp_enqueue_script( 'faic-photoshoot', plugins_url( 'assets/photoshoot.js', FAIC_FILE ), array( 'jquery' ), FAIC_VERSION, true );
		wp_localize_script(
			'faic-photoshoot',
			'faicPhotoshoot',
			array(
				'ajaxUrl' => admin_url( 'admin-ajax.php' ),
				'nonce'   => wp_create_nonce( self::NONCE ),
				'i18n'    => array(
					'creating'   => __( 'در حال ساخت…', 'fashion-ai-connector' ),
					'running'    => __( 'در حال عکاسی؛ این صفحه خودکار به‌روز می‌شود.', 'fashion-ai-connector' ),
					'review'     => __( 'نتیجه‌ها آماده‌اند؛ عکس‌های مورد نظر را انتخاب و تأیید کنید.', 'fashion-ai-connector' ),
					'published'  => __( 'عکس‌ها به گالری محصول اضافه شدند. صفحه را تازه کنید.', 'fashion-ai-connector' ),
					'notReady'   => __( 'عکس انتخاب‌شده هنوز در پلتفرم آماده نیست؛ یک دقیقه دیگر دوباره امتحان کنید.', 'fashion-ai-connector' ),
					'added'      => __( 'به گالری اضافه شد؛ بعد از همگام‌سازی (حدود یک دقیقه) قابل انتخاب است.', 'fashion-ai-connector' ),
					'aiBadge'    => __( 'تصویر ساخته‌شده با هوش مصنوعی', 'fashion-ai-connector' ),
					'chooseRole' => __( 'حداقل عکس جلو را انتخاب کنید.', 'fashion-ai-connector' ),
				),
			)
		);
	}

	/** @param WP_Post $post */
	public function render( $post ): void {
		$product = wc_get_product( $post->ID );
		if ( ! $product ) {
			return;
		}
		$status = $this->api->cached_status();
		if ( null === $status ) {
			echo '<p>' . esc_html__( 'ارتباط با پلتفرم برقرار نشد.', 'fashion-ai-connector' ) . '</p>';
			return;
		}
		$images = array_values( array_filter( array_merge( array( (int) $product->get_image_id() ), array_map( 'intval', $product->get_gallery_image_ids() ) ) ) );
		$costs  = (array) ( $status['costs'] ?? array() );
		echo '<div id="faic-ps" data-product="' . esc_attr( (string) $post->ID ) . '" data-batch="' . esc_attr( (string) get_post_meta( $post->ID, self::META_BATCH, true ) ) . '" data-shot-cost="' . esc_attr( (string) ( $costs['shot'] ?? 0 ) ) . '">';
		printf(
			'<p>%1$s <strong>%2$s</strong> — %3$s <strong class="faic-cost">0</strong></p>',
			esc_html__( 'موجودی اعتبار:', 'fashion-ai-connector' ),
			esc_html( number_format_i18n( (int) ( $status['balance'] ?? 0 ) ) ),
			esc_html__( 'هزینه این عکاسی:', 'fashion-ai-connector' )
		);
		echo '<p><strong>' . esc_html__( '۱. عکس‌های لباس', 'fashion-ai-connector' ) . '</strong></p><div class="faic-photos" style="display:flex;flex-wrap:wrap;gap:8px">';
		foreach ( $images as $id ) {
			printf( '<label style="text-align:center">%1$s<br /><select data-attachment="%2$s"><option value="">—</option>', wp_get_attachment_image( $id, array( 80, 80 ) ), esc_attr( (string) $id ) );
			foreach ( self::ROLES as $role ) {
				printf( '<option value="%1$s">%2$s</option>', esc_attr( $role ), esc_html( self::role_label( $role ) ) );
			}
			echo '</select></label>';
		}
		echo '</div><p><button type="button" class="button faic-add-photo">' . esc_html__( 'افزودن عکس از کتابخانه رسانه', 'fashion-ai-connector' ) . '</button></p>';

		echo '<p><strong>' . esc_html__( '۲. مشخصات', 'fashion-ai-connector' ) . '</strong></p><p>';
		self::select( 'knitType', __( 'بافت', 'fashion-ai-connector' ), self::KNITS );
		self::select( 'thickness', __( 'ضخامت', 'fashion-ai-connector' ), self::THICKNESS );
		$sizes = self::sizes( $product );
		echo '<label>' . esc_html__( 'سایز تن مدل', 'fashion-ai-connector' ) . ' <select name="faic_model_size">';
		foreach ( $sizes as $size ) {
			printf( '<option value="%1$s">%1$s</option>', esc_attr( $size ) );
		}
		echo '</select></label></p>';

		echo '<p><strong>' . esc_html__( '۳. مدل و شات‌ها', 'fashion-ai-connector' ) . '</strong></p><p><select name="faic_pack">';
		foreach ( (array) ( $status['packs'] ?? array() ) as $pack ) {
			printf( '<option value="%1$s">%2$s</option>', esc_attr( (string) $pack['id'] ), esc_html( (string) $pack['name'] ) );
		}
		echo '</select></p><p class="faic-shots">';
		foreach ( (array) ( $status['shotTypes'] ?? array() ) as $shot ) {
			printf( '<label style="margin-inline-end:12px"><input type="checkbox" value="%1$s" %2$s /> %3$s</label>', esc_attr( (string) $shot ), checked( 'FRONT_FULL' === $shot, true, false ), esc_html( self::shot_label( (string) $shot ) ) );
		}
		echo '</p>';
		if ( empty( $status['packs'] ) ) {
			echo '<p class="description">' . esc_html__( 'هنوز مدل قفل‌شده‌ای ندارید؛ آن را در پنل فروشنده بسازید.', 'fashion-ai-connector' ) . '</p>';
		}
		echo '<p><button type="button" class="button button-primary faic-create">' . esc_html__( 'ساخت عکس‌ها', 'fashion-ai-connector' ) . '</button> <span class="faic-msg"></span></p>';
		echo '<div class="faic-results"></div></div>';
	}

	private static function select( string $name, string $label, array $values ): void {
		echo '<label style="margin-inline-end:12px">' . esc_html( $label ) . ' <select name="faic_' . esc_attr( $name ) . '">';
		foreach ( $values as $v ) {
			printf( '<option value="%1$s">%1$s</option>', esc_attr( $v ) );
		}
		echo '</select></label>';
	}

	/** @return list<string> sizes of the product (variation size attribute, or FREE). */
	public static function sizes( $product ): array {
		$sizes = array();
		foreach ( $product->get_attributes() as $attribute ) {
			$name = is_object( $attribute ) ? (string) $attribute->get_name() : '';
			if ( in_array( strtolower( $name ), array( 'size', 'pa_size', 'سایز', 'pa_سایز', 'اندازه', 'pa_اندازه' ), true ) ) {
				$sizes = $attribute->is_taxonomy() ? wc_get_product_terms( $product->get_id(), $name, array( 'fields' => 'names' ) ) : $attribute->get_options();
			}
		}
		return empty( $sizes ) ? array( 'FREE' ) : array_values( array_map( 'strval', $sizes ) );
	}

	private static function role_label( string $role ): string {
		return array(
			'FRONT'  => __( 'جلو', 'fashion-ai-connector' ),
			'BACK'   => __( 'پشت', 'fashion-ai-connector' ),
			'DETAIL' => __( 'جزئیات بافت', 'fashion-ai-connector' ),
		)[ $role ] ?? $role;
	}

	private static function shot_label( string $shot ): string {
		return array(
			'FRONT_FULL'     => __( 'تمام‌قد از جلو', 'fashion-ai-connector' ),
			'BACK_FULL'      => __( 'تمام‌قد از پشت', 'fashion-ai-connector' ),
			'THREE_QUARTER'  => __( 'سه‌رخ', 'fashion-ai-connector' ),
			'HALF_BODY'      => __( 'نیم‌تنه', 'fashion-ai-connector' ),
			'DETAIL_CLOSEUP' => __( 'نمای نزدیک بافت', 'fashion-ai-connector' ),
		)[ $shot ] ?? $shot;
	}

	/** Nonce and edit_post on the product; returns the product id. */
	private function guard(): int {
		check_ajax_referer( self::NONCE, 'nonce' );
		$product_id = isset( $_POST['product'] ) ? absint( wp_unslash( $_POST['product'] ) ) : 0;
		if ( $product_id <= 0 || 'product' !== get_post_type( $product_id ) || ! current_user_can( 'edit_post', $product_id ) ) {
			wp_send_json_error( array( 'code' => 'FORBIDDEN' ), 403 );
		}
		return $product_id;
	}

	private function fail( FAIC_Api_Error $e ): void {
		wp_send_json_error( array( 'code' => $e->error_code, 'message' => $e->getMessage() ), $e->status >= 400 ? $e->status : 502 );
	}

	/**
	 * The create body from the posted form (validated here and again by the platform).
	 *
	 * @param array<string, mixed> $post
	 * @return array<string, mixed>|null
	 */
	public static function create_body( int $product_id, array $post ): ?array {
		$photos = array();
		foreach ( (array) ( $post['photos'] ?? array() ) as $photo ) {
			$role = isset( $photo['role'] ) ? (string) $photo['role'] : '';
			$id   = isset( $photo['attachmentId'] ) ? absint( $photo['attachmentId'] ) : 0;
			if ( $id > 0 && in_array( $role, self::ROLES, true ) ) {
				$photos[] = array( 'role' => $role, 'attachmentId' => (string) $id, 'colorName' => null, 'colorTarget' => null );
			}
		}
		if ( ! in_array( 'FRONT', array_column( $photos, 'role' ), true ) ) {
			return null;
		}
		$shots = array_values( array_filter( array_map( 'sanitize_key', (array) ( $post['shots'] ?? array() ) ) ) );
		return array(
			'productId'      => (string) $product_id,
			'photos'         => array_slice( $photos, 0, 10 ),
			'spec'           => array(
				'knitType'       => in_array( $post['knitType'] ?? '', self::KNITS, true ) ? $post['knitType'] : 'PLAIN',
				'thickness'      => in_array( $post['thickness'] ?? '', self::THICKNESS, true ) ? $post['thickness'] : 'MEDIUM',
				'modelWearsSize' => mb_substr( sanitize_text_field( (string) ( $post['modelWearsSize'] ?? '' ) ), 0, 20 ),
			),
			'identityPackId' => sanitize_text_field( (string) ( $post['identityPackId'] ?? '' ) ),
			'shotTypes'      => array_map( 'strtoupper', $shots ),
		);
	}

	public function ajax_create(): void {
		$product_id = $this->guard();
		$body       = self::create_body( $product_id, wp_unslash( $_POST ) ); // phpcs:ignore WordPress.Security.NonceVerification.Missing -- guard().
		if ( null === $body ) {
			wp_send_json_error( array( 'code' => 'NO_FRONT_PHOTO' ), 400 );
		}
		// One key per press of the button (the JS sends it), so a double click makes one batch.
		$key = isset( $_POST['key'] ) ? sanitize_key( wp_unslash( $_POST['key'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Missing
		try {
			$res = $this->api->photoshoot( $body, '' !== $key ? $key : FAIC_Signer::delivery_id() );
		} catch ( FAIC_Api_Error $e ) {
			$this->fail( $e );
			return;
		}
		update_post_meta( $product_id, self::META_BATCH, sanitize_text_field( (string) $res['batchId'] ) );
		delete_transient( 'faic_status' );
		wp_send_json_success( $res );
	}

	public function ajax_batch(): void {
		$product_id = $this->guard();
		$batch      = (string) get_post_meta( $product_id, self::META_BATCH, true );
		if ( '' === $batch ) {
			wp_send_json_success( null );
		}
		try {
			wp_send_json_success( $this->api->batch( $batch ) );
		} catch ( FAIC_Api_Error $e ) {
			$this->fail( $e );
		}
	}

	public function ajax_publish(): void {
		$product_id = $this->guard();
		$batch      = (string) get_post_meta( $product_id, self::META_BATCH, true );
		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- guard().
		$approve = isset( $_POST['approve'] ) && is_array( $_POST['approve'] ) ? wp_unslash( $_POST['approve'] ) : array();
		$list    = array();
		foreach ( $approve as $item ) {
			$ids = array_values( array_map( 'sanitize_text_field', (array) ( $item['mediaIds'] ?? array() ) ) );
			if ( ! empty( $item['jobId'] ) && ! empty( $ids ) ) {
				$list[] = array( 'jobId' => sanitize_text_field( (string) $item['jobId'] ), 'mediaIds' => array_slice( $ids, 0, 4 ) );
			}
		}
		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- guard().
		$featured = isset( $_POST['featuredShot'] ) ? strtoupper( sanitize_key( wp_unslash( $_POST['featuredShot'] ) ) ) : '';
		try {
			$res = $this->api->publish( $batch, array( 'approve' => $list, 'featuredShot' => '' !== $featured ? $featured : null ) );
		} catch ( FAIC_Api_Error $e ) {
			$this->fail( $e );
			return;
		}
		wp_send_json_success( $res );
	}

	/** A photo chosen from the media library joins the product gallery (then syncs to the platform). */
	public function ajax_add_gallery(): void {
		$product_id = $this->guard();
		$attachment = isset( $_POST['attachment'] ) ? absint( wp_unslash( $_POST['attachment'] ) ) : 0; // phpcs:ignore WordPress.Security.NonceVerification.Missing
		$product    = wc_get_product( $product_id );
		if ( ! $product || ! wp_attachment_is_image( $attachment ) ) {
			wp_send_json_error( array( 'code' => 'INVALID' ), 400 );
		}
		$gallery = array_map( 'intval', $product->get_gallery_image_ids() );
		if ( ! in_array( $attachment, $gallery, true ) && (int) $product->get_image_id() !== $attachment ) {
			$gallery[] = $attachment;
			$product->set_gallery_image_ids( $gallery );
			$product->save();
		}
		wp_send_json_success( array( 'attachmentId' => $attachment ) );
	}
}
