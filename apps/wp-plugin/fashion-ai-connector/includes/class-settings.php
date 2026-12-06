<?php
/**
 * Stored connection state. The shared secret is never autoloaded nor shown again.
 *
 * @package FashionAiConnector
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

class FAIC_Settings {

	public const OPTION_PLATFORM   = 'faic_platform_url';
	public const OPTION_CONNECTION = 'faic_connection_id';
	public const OPTION_SECRET     = 'faic_secret';
	public const OPTION_PANEL      = 'faic_panel_url';
	public const OPTION_PENDING    = 'faic_pairing_started';
	public const OPTION_AUTOINSERT = 'faic_auto_insert';
	/** Pairing must be finished within this many seconds of pressing «اتصال». */
	public const PAIRING_WINDOW = 1800;

	public function platform_url(): string {
		$url = (string) get_option( self::OPTION_PLATFORM, FAIC_DEFAULT_PLATFORM_URL );
		return untrailingslashit( '' !== $url ? $url : FAIC_DEFAULT_PLATFORM_URL );
	}

	public function set_platform_url( string $url ): void {
		update_option( self::OPTION_PLATFORM, esc_url_raw( untrailingslashit( $url ) ), false );
	}

	public function connection_id(): string {
		return (string) get_option( self::OPTION_CONNECTION, '' );
	}

	public function secret(): string {
		return (string) get_option( self::OPTION_SECRET, '' );
	}

	public function panel_url(): string {
		return (string) get_option( self::OPTION_PANEL, '' );
	}

	public function is_connected(): bool {
		return '' !== $this->connection_id() && '' !== $this->secret();
	}

	public function start_pairing( ?int $now = null ): void {
		update_option( self::OPTION_PENDING, (string) ( $now ?? time() ), false );
	}

	public function pairing_open( ?int $now = null ): bool {
		$started = (int) get_option( self::OPTION_PENDING, '0' );
		return $started > 0 && ( $now ?? time() ) - $started <= self::PAIRING_WINDOW;
	}

	public function save_connection( string $connection_id, string $secret, string $platform_url, string $panel_url ): void {
		update_option( self::OPTION_CONNECTION, $connection_id, false );
		update_option( self::OPTION_SECRET, $secret, false );
		update_option( self::OPTION_PLATFORM, esc_url_raw( untrailingslashit( $platform_url ) ), false );
		update_option( self::OPTION_PANEL, esc_url_raw( $panel_url ), false );
		delete_option( self::OPTION_PENDING );
	}

	public function forget(): void {
		foreach ( array( self::OPTION_CONNECTION, self::OPTION_SECRET, self::OPTION_PANEL, self::OPTION_PENDING ) as $option ) {
			delete_option( $option );
		}
		delete_transient( 'faic_status' );
		delete_transient( 'faic_categories' );
	}

	public function auto_insert(): bool {
		return 'yes' === get_option( self::OPTION_AUTOINSERT, 'no' );
	}
}
