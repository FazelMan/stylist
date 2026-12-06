<?php

declare(strict_types=1);

namespace FAIC\Tests;

final class MeasurementsTest extends TestCase {

	private array $data = array(
		'categories'        => array(
			array( 'id' => 'top.shirt', 'nameFa' => 'پیراهن', 'isLeaf' => true, 'measurementKeys' => array( 'length', 'chest_flat' ) ),
		),
		'maps'              => array( array( 'wooCategoryId' => '15', 'categoryId' => 'top.shirt' ) ),
		'measurementLabels' => array( 'length' => 'قد لباس', 'chest_flat' => 'عرض سینه' ),
	);

	public function test_keys_come_from_the_mapped_category(): void {
		$this->assertSame( array( 'length' => 'قد لباس', 'chest_flat' => 'عرض سینه' ), \FAIC_Measurements::keys_from( $this->data, array( 9, 15 ) ) );
		$this->assertSame( array(), \FAIC_Measurements::keys_from( $this->data, array( 9 ) ) );
	}

	public function test_sanitize_keeps_known_keys_in_range_with_persian_digits(): void {
		$keys = array( 'length' => 'x', 'chest_flat' => 'y' );
		$this->assertSame(
			array( 'length' => 70.5, 'chest_flat' => 52.0 ),
			\FAIC_Measurements::sanitize( array( 'length' => '۷۰٫۵', 'chest_flat' => '52', 'evil' => '10' ), $keys )
		);
		$this->assertSame( array(), \FAIC_Measurements::sanitize( array( 'length' => '0', 'chest_flat' => '400' ), $keys ) );
		$this->assertSame( array(), \FAIC_Measurements::sanitize( array( 'length' => 'abc' ), $keys ) );
	}
}
