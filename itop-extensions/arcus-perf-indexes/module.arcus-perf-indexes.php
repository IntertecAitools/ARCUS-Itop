<?php

/**
 * Arcus: database indexes for large ticket histories (PRF-12).
 *
 * iTop indexes external keys, the final class, the operational status and the
 * ticket ref, but not dates nor each class's own status. Past a few hundred
 * thousand tickets, the date windows of the dashboards and the open queues
 * then read every row. This declares the indexes in the data model, so iTop's
 * setup creates them and keeps them: an index added by hand in MySQL is one
 * iTop does not know, and its setup drops it at the next upgrade.
 *
 * Changes no field and no screen. Measurements and install steps:
 * docs/performance-db-tuning.md.
 */
SetupWebPage::AddModule(
	__FILE__,
	'arcus-perf-indexes/1.0.0',
	[
		'label' => 'Arcus: indexes for large ticket histories',
		'category' => 'business',

		'dependencies' => [
			'itop-tickets/3.0.0',
			'itop-request-mgmt-itil/3.0.0',
			'itop-incident-mgmt-itil/3.0.0',
			'itop-change-mgmt-itil/3.0.0',
		],
		'mandatory' => false,
		'visible' => true,

		'datamodel' => [],
		'data.struct' => [],
		'data.sample' => [],

		'doc.manual_setup' => '',
		'doc.more_information' => '',

		'settings' => [],
	]
);
