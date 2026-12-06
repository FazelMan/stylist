<?php

declare(strict_types=1);

namespace FAIC\Tests;

final class FrontendTest extends TestCase {

	public function test_size_table_is_escaped_and_marks_missing_values(): void {
		$html = \FAIC_Frontend::size_table(
			array( 'M' => array( 'length' => 70.0, 'chest_flat' => 52.5 ), '<L>' => array( 'length' => 72.0 ) ),
			array( 'length' => 'قد لباس', 'chest_flat' => '<b>عرض</b>' )
		);
		$this->assertStringContainsString( '<th>قد لباس</th>', $html );
		$this->assertStringContainsString( '&lt;b&gt;عرض&lt;/b&gt;', $html );
		$this->assertStringContainsString( '<th>&lt;L&gt;</th><td>72.0</td><td>—</td>', $html );
	}

	public function test_no_measurements_no_table(): void {
		$this->assertSame( '', \FAIC_Frontend::size_table( array(), array() ) );
	}
}
