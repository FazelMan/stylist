<?php

declare(strict_types=1);

namespace FAIC\Tests;

final class PhotoshootTest extends TestCase {

	public function test_create_body_needs_a_front_photo_and_drops_unknown_roles(): void {
		$this->assertNull( \FAIC_Photoshoot::create_body( 5, array( 'photos' => array( array( 'role' => 'BACK', 'attachmentId' => '9' ) ) ) ) );
		$body = \FAIC_Photoshoot::create_body(
			5,
			array(
				'photos'         => array(
					array( 'role' => 'FRONT', 'attachmentId' => '9' ),
					array( 'role' => 'EVIL', 'attachmentId' => '10' ),
					array( 'role' => 'BACK', 'attachmentId' => '0' ),
				),
				'shots'          => array( 'front_full', 'BACK_FULL' ),
				'knitType'       => 'RIB',
				'thickness'      => 'nope',
				'modelWearsSize' => 'M',
				'identityPackId' => 'pack1',
			)
		);
		$this->assertSame( '5', $body['productId'] );
		$this->assertSame( array( array( 'role' => 'FRONT', 'attachmentId' => '9', 'colorName' => null, 'colorTarget' => null ) ), $body['photos'] );
		$this->assertSame( array( 'FRONT_FULL', 'BACK_FULL' ), $body['shotTypes'] );
		$this->assertSame( array( 'knitType' => 'RIB', 'thickness' => 'MEDIUM', 'modelWearsSize' => 'M' ), $body['spec'] );
	}
}
