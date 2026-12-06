<?php

declare(strict_types=1);

namespace FAIC\Tests;

final class SignerTest extends TestCase {

	/** Same vector as apps/api/tests/unit/woocommerce.test.ts. */
	public function test_matches_the_shared_vector(): void {
		$body = '{"topic":"product.updated","resourceId":"42","dateModified":"2026-12-01T10:00:00Z"}';
		$this->assertSame(
			'acd76d5683deb8213174db04a272fdad36206db6f198d252a0c796c19c2034fe',
			\FAIC_Signer::sign( 'test-shared-secret-0123456789', '1765000000', 'post', '/v1/integrations/woocommerce/webhook', 'd-0001', $body )
		);
	}

	public function test_headers_carry_connection_timestamp_delivery_and_signature(): void {
		$h = \FAIC_Signer::headers( 'cmconn0123456789', 'secret', 'GET', '/v1/x', 'd-1', '', 1765000000 );
		$this->assertSame( 'cmconn0123456789', $h['X-Fai-Connection'] );
		$this->assertSame( '1765000000', $h['X-Fai-Timestamp'] );
		$this->assertSame( 'd-1', $h['X-Fai-Delivery'] );
		$this->assertSame( \FAIC_Signer::sign( 'secret', '1765000000', 'GET', '/v1/x', 'd-1', '' ), $h['X-Fai-Signature'] );
	}

	public function test_delivery_ids_are_random_and_accepted_by_the_platform(): void {
		$a = \FAIC_Signer::delivery_id();
		$this->assertMatchesRegularExpression( '/^[A-Za-z0-9._:-]{1,64}$/', $a );
		$this->assertNotSame( $a, \FAIC_Signer::delivery_id() );
	}
}
