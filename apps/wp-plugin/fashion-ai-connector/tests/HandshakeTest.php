<?php

declare(strict_types=1);

namespace FAIC\Tests;

final class HandshakeTest extends TestCase {

	private function body(): array {
		return array(
			'connectionId' => 'cmconn0123456789',
			'secret'       => str_repeat( 'cd', 32 ),
			'platformUrl'  => 'https://api.example.test',
			'panelUrl'     => 'https://panel.example.test/dashboard/integrations/woocommerce',
		);
	}

	public function test_refused_without_a_pairing_started_on_this_site(): void {
		$settings = new \FAIC_Settings();
		$res      = ( new \FAIC_Handshake( $settings ) )->handle( new \WP_REST_Request( $this->body() ) );
		$this->assertInstanceOf( \WP_Error::class, $res );
		$this->assertSame( '', $settings->secret() );
	}

	public function test_refused_after_the_pairing_window(): void {
		$settings = new \FAIC_Settings();
		$settings->start_pairing( time() - 3600 );
		$this->assertInstanceOf( \WP_Error::class, ( new \FAIC_Handshake( $settings ) )->handle( new \WP_REST_Request( $this->body() ) ) );
	}

	public function test_stores_the_connection_once_and_closes_the_pairing(): void {
		$settings = new \FAIC_Settings();
		$settings->start_pairing();
		$res = ( new \FAIC_Handshake( $settings ) )->handle( new \WP_REST_Request( $this->body() ) );
		$this->assertInstanceOf( \WP_REST_Response::class, $res );
		$this->assertSame( array( 'ok' => true, 'pluginVersion' => '0.1.0' ), $res->data );
		$this->assertSame( 'cmconn0123456789', $settings->connection_id() );
		$this->assertTrue( $settings->is_connected() );
		$this->assertFalse( $settings->pairing_open() );
		// A second handshake (no pairing open) cannot replace the secret.
		$other           = $this->body();
		$other['secret'] = str_repeat( 'ef', 32 );
		$this->assertInstanceOf( \WP_Error::class, ( new \FAIC_Handshake( $settings ) )->handle( new \WP_REST_Request( $other ) ) );
		$this->assertSame( str_repeat( 'cd', 32 ), $settings->secret() );
	}

	public function test_malformed_handshake_is_refused(): void {
		$settings = new \FAIC_Settings();
		$settings->start_pairing();
		$bad           = $this->body();
		$bad['secret'] = 'short';
		$this->assertInstanceOf( \WP_Error::class, ( new \FAIC_Handshake( $settings ) )->handle( new \WP_REST_Request( $bad ) ) );
		$bad                = $this->body();
		$bad['platformUrl'] = 'javascript:alert(1)';
		$this->assertInstanceOf( \WP_Error::class, ( new \FAIC_Handshake( $settings ) )->handle( new \WP_REST_Request( $bad ) ) );
	}
}
