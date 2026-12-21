<?php
/**
 * ADR 0076: the plugin's size-chart import (pure parts; the platform parses the file).
 */

declare(strict_types=1);

namespace FAIC\Tests;

final class SizeChartsTest extends TestCase {

	/** A table as the platform answers it (Holiday D274 trousers). */
	private function table(): array {
		return array(
			'title'   => 'شلوار زنانه',
			'part'    => 'BOTTOM',
			'fit'     => 'RELAXED',
			'note'    => 'کمر کش دارد',
			'columns' => array(
				array( 'label' => 'دور کمر', 'key' => 'waist_flat', 'circumference' => true ),
				array( 'label' => '<b>دور باسن</b>', 'key' => 'hip_flat', 'circumference' => true ),
			),
			'rows'    => array(
				array( 'size' => 'M', 'values' => array( array( 'min' => 70, 'max' => 76 ), 106 ) ),
				array( 'size' => 'L', 'values' => array( array( 'min' => 76, 'max' => 82 ), null ) ),
			),
		);
	}

	public function test_item_codes_from_titles(): void {
		$this->assertSame( array( 'A548' ), \FAIC_Size_Charts::codes_in_title( 'سویشرت زنانه A548' ) );
		$this->assertSame( array( 'D274' ), \FAIC_Size_Charts::codes_in_title( 'شلوار d۲۷۴ مشکی' ) );
		$this->assertSame( array(), \FAIC_Size_Charts::codes_in_title( 'هودی 2024 سایز XL' ) );
	}

	public function test_sku_belongs_to_a_code_when_no_letter_follows(): void {
		$this->assertTrue( \FAIC_Size_Charts::sku_matches( 'D274-M', 'D274' ) );
		$this->assertTrue( \FAIC_Size_Charts::sku_matches( 'd2740408', 'D274' ) );
		$this->assertFalse( \FAIC_Size_Charts::sku_matches( 'D274M', 'D274' ) );
		$this->assertFalse( \FAIC_Size_Charts::sku_matches( 'A274-M', 'D274' ) );
	}

	public function test_parts_follow_the_mapped_platform_category(): void {
		$this->assertSame( array( 'TOP' ), \FAIC_Size_Charts::parts_for( 'outer.manteau' ) );
		$this->assertSame( array( 'BOTTOM' ), \FAIC_Size_Charts::parts_for( 'kids.bottom' ) );
		$this->assertSame( array( 'TOP', 'BOTTOM' ), \FAIC_Size_Charts::parts_for( 'set.full' ) );
		$this->assertSame( array(), \FAIC_Size_Charts::parts_for( 'acc.bag' ) );
		$this->assertSame( array(), \FAIC_Size_Charts::parts_for( null ) );
		$this->assertTrue( \FAIC_Size_Charts::table_fits( $this->table(), array( 'BOTTOM' ) ) );
		$this->assertFalse( \FAIC_Size_Charts::table_fits( $this->table(), array( 'TOP' ) ) );
		$this->assertFalse( \FAIC_Size_Charts::table_fits( $this->table(), array() ) );
	}

	public function test_sizes_meet_in_one_spelling(): void {
		$this->assertSame( '2XL', \FAIC_Size_Charts::size_key( 'xxl' ) );
		$this->assertSame( 'FREE', \FAIC_Size_Charts::size_key( 'فری سایز' ) );
		$this->assertSame( '38', \FAIC_Size_Charts::size_key( '۳۸' ) );
	}

	public function test_flat_values_only_for_the_size_and_the_category_keys(): void {
		$flat = array(
			array( 'size' => 'M', 'key' => 'waist_flat', 'valueCm' => 35 ),
			array( 'size' => 'M', 'key' => 'hip_flat', 'valueCm' => 53 ),
			array( 'size' => 'M', 'key' => 'length', 'valueCm' => 109 ),
			array( 'size' => 'XXL', 'key' => 'waist_flat', 'valueCm' => 44 ),
		);
		$keys = array( 'waist_flat' => 'x', 'hip_flat' => 'y' );
		$this->assertSame( array( 'waist_flat' => 35.0, 'hip_flat' => 53.0 ), \FAIC_Size_Charts::flat_for_size( $flat, 'M', $keys ) );
		$this->assertSame( array( 'waist_flat' => 44.0 ), \FAIC_Size_Charts::flat_for_size( $flat, '2XL', $keys ) );
		$this->assertSame( array(), \FAIC_Size_Charts::flat_for_size( $flat, 'S', $keys ) );
	}

	public function test_stored_chart_is_read_back_and_junk_is_none(): void {
		$chart = array( 'tables' => array( $this->table() ), 'code' => 'D274', 'updatedAt' => '2026-12-20T10:00:00.000Z' );
		$this->assertSame( 'D274', \FAIC_Size_Charts::read_chart( json_encode( $chart ) )['code'] ?? null );
		$this->assertNull( \FAIC_Size_Charts::read_chart( '{"tables":"x"}' ) );
		$this->assertNull( \FAIC_Size_Charts::read_chart( '' ) );
	}

	public function test_chart_html_keeps_the_brand_numbers_and_escapes_labels(): void {
		$html = \FAIC_Size_Charts::render_chart( array( 'tables' => array( $this->table() ) ) );
		$this->assertStringContainsString( '<h4>شلوار زنانه <small>(راحت)</small></h4>', $html );
		$this->assertStringContainsString( '<p>کمر کش دارد</p>', $html );
		$this->assertStringContainsString( '&lt;b&gt;دور باسن&lt;/b&gt;', $html );
		$this->assertStringContainsString( '<tr><th>M</th><td>70–76</td><td>106</td></tr>', $html );
		$this->assertStringContainsString( '<tr><th>L</th><td>76–82</td><td>—</td></tr>', $html );
	}
}
