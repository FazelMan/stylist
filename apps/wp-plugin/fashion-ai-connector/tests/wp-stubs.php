<?php
/** Minimal WordPress classes the plugin returns (functions are stubbed per test by Brain Monkey). */

declare(strict_types=1);

class WP_Error {
	public function __construct( public string $code = '', public string $message = '', public array $data = array() ) {}
}

class WP_REST_Response {
	public function __construct( public mixed $data = null, public int $status = 200 ) {}
}

class WP_REST_Request {
	public function __construct( private array $json = array() ) {}

	public function get_json_params(): array {
		return $this->json;
	}
}
