-- This module's own tables. No migrations, ever - this file is the single
-- source of truth for this module's schema, edited directly (same rule as
-- mff-core's own App_backend/install/schema.sql). Every table MUST be
-- prefixed with module.manifest.json's tablePrefix ("lab_").
--
-- Imported by mff-core's own moduleDatabaseProvisioner.js, against this
-- module's own dedicated database (mff_module_lab) created for it at
-- Install/Update time - see docs/MFF-Core_module-database-provisioning.md.
-- There is no setup_users table here, so user ids carry no foreign key.

-- Who may see and change each tab is core's (Setup > Preferences > Access), so
-- there is no access table here.

-- Inventory, ported from the previous app. Columns, types and id values follow
-- the old tables (name prefixed "lab_") so that the old rows import as they are.
-- Suppliers and tags are core's, not Lab's.

-- One row per physical item; the typed table below it holds what only that kind has.
CREATE TABLE IF NOT EXISTS lab_assets (
  id INT(11) NOT NULL AUTO_INCREMENT,
  asset_type ENUM('xray_puck','cryoem_puck','dry_shipper','puck_shelf','equipment','resource','it') NOT NULL,
  name VARCHAR(255) NOT NULL,
  barcode VARCHAR(100) DEFAULT NULL,
  cost_gbp DECIMAL(10,2) DEFAULT NULL,
  manufacturer VARCHAR(255) DEFAULT NULL,
  distributor VARCHAR(255) DEFAULT NULL,
  website VARCHAR(500) DEFAULT NULL,
  purchase_date DATE DEFAULT NULL,
  status ENUM('available','in_use','maintenance','retired','broken') DEFAULT 'available',
  notes TEXT DEFAULT NULL,
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  life_years INT(11) DEFAULT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY barcode (barcode),
  KEY idx_asset_type (asset_type),
  KEY idx_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lab_equipment (
  id INT(11) NOT NULL AUTO_INCREMENT,
  asset_id INT(11) NOT NULL,
  serial_number VARCHAR(255) DEFAULT NULL,
  manual_file_path VARCHAR(500) DEFAULT NULL,
  sop_file_path VARCHAR(500) DEFAULT NULL,
  picture_file_path VARCHAR(500) DEFAULT NULL,
  room_id INT(11) DEFAULT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY asset_id (asset_id),
  CONSTRAINT lab_equipment_asset_fk FOREIGN KEY (asset_id) REFERENCES lab_assets (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lab_xray_pucks (
  id INT(11) NOT NULL AUTO_INCREMENT,
  asset_id INT(11) NOT NULL,
  capacity INT(11) DEFAULT NULL,
  -- A puck has no name of its own: lab_assets.name is filled from this number.
  puck_number VARCHAR(50) DEFAULT NULL,
  PRIMARY KEY (id),
  KEY idx_asset_id (asset_id),
  CONSTRAINT lab_xray_pucks_asset_fk FOREIGN KEY (asset_id) REFERENCES lab_assets (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- puck_number, storage and the shelf (a PUCK shelf's lab_assets id) are on the
-- paper puck form. What sits in each of its wells (12, or 11 for a Molecular Dimensions puck) is lab_cryoem_puck_positions.
CREATE TABLE IF NOT EXISTS lab_cryoem_pucks (
  id INT(11) NOT NULL AUTO_INCREMENT,
  asset_id INT(11) NOT NULL,
  capacity INT(11) DEFAULT NULL,
  -- mitegen-gen2-cryoem (12 wells) or moldim-cryoem (11 wells); the capacity follows from it.
  kind VARCHAR(30) NOT NULL DEFAULT 'mitegen-gen2-cryoem',
  puck_number VARCHAR(50) DEFAULT NULL,
  storage VARCHAR(255) DEFAULT NULL,
  shelf_asset_id INT(11) DEFAULT NULL,
  -- The slot on that shelf, 1 at the bottom (CryoEM's Storage tab).
  shelf_slot INT(11) DEFAULT NULL,
  -- Free text: where the puck is now, e.g. "at Leeds facility over the break".
  location VARCHAR(255) DEFAULT NULL,
  PRIMARY KEY (id),
  KEY idx_asset_id (asset_id),
  CONSTRAINT lab_cryoem_pucks_asset_fk FOREIGN KEY (asset_id) REFERENCES lab_assets (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lab_puck_shelves (
  id INT(11) NOT NULL AUTO_INCREMENT,
  asset_id INT(11) NOT NULL,
  capacity INT(11) DEFAULT NULL,
  PRIMARY KEY (id),
  KEY idx_asset_id (asset_id),
  CONSTRAINT lab_puck_shelves_asset_fk FOREIGN KEY (asset_id) REFERENCES lab_assets (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lab_dry_shippers (
  id INT(11) NOT NULL AUTO_INCREMENT,
  asset_id INT(11) NOT NULL,
  lifetime INT(11) DEFAULT NULL,
  volume DECIMAL(10,2) DEFAULT NULL,
  weight DECIMAL(10,2) DEFAULT NULL,
  holding_time INT(11) DEFAULT NULL,
  retirement_date DATE DEFAULT NULL,
  dls_code VARCHAR(30) DEFAULT NULL,
  PRIMARY KEY (id),
  KEY idx_asset_id (asset_id),
  CONSTRAINT lab_dry_shippers_asset_fk FOREIGN KEY (asset_id) REFERENCES lab_assets (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- What was in each position of a CryoEM PUCK, and when. A row with removed_at NULL
-- is what is there now; the others are the history. grid_box_id is CryoEM's grid
-- box; grid_box_label is its number as it was when placed, so the history still
-- reads if CryoEM no longer has the box. placed_by and removed_by are core user ids.
CREATE TABLE IF NOT EXISTS lab_cryoem_puck_positions (
  id INT(11) NOT NULL AUTO_INCREMENT,
  puck_asset_id INT(11) NOT NULL,
  position TINYINT(4) NOT NULL,
  grid_box_id INT(11) NOT NULL,
  grid_box_label VARCHAR(100) DEFAULT NULL,
  placed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  placed_by INT(11) DEFAULT NULL,
  removed_at DATETIME DEFAULT NULL,
  removed_by INT(11) DEFAULT NULL,
  PRIMARY KEY (id),
  KEY idx_puck (puck_asset_id, position),
  KEY idx_grid_box (grid_box_id),
  CONSTRAINT lab_cryoem_puck_positions_asset_fk FOREIGN KEY (puck_asset_id) REFERENCES lab_assets (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lab_chemicals (
  id INT(11) NOT NULL AUTO_INCREMENT,
  cas VARCHAR(20) DEFAULT NULL,
  short_name VARCHAR(100) NOT NULL,
  full_name VARCHAR(500) NOT NULL,
  iupac_name VARCHAR(500) DEFAULT NULL,
  synonyms TEXT DEFAULT NULL,
  molecular_formula VARCHAR(100) DEFAULT NULL,
  molecular_weight DECIMAL(10,4) DEFAULT NULL,
  form VARCHAR(100) DEFAULT NULL,
  grade VARCHAR(100) DEFAULT NULL,
  purity VARCHAR(100) DEFAULT NULL,
  ph VARCHAR(50) DEFAULT NULL,
  pka VARCHAR(50) DEFAULT NULL,
  density VARCHAR(50) DEFAULT NULL,
  melting_point VARCHAR(50) DEFAULT NULL,
  boiling_point VARCHAR(50) DEFAULT NULL,
  storage_condition ENUM('RT','4C','-20C','-80C') NOT NULL DEFAULT 'RT',
  description TEXT DEFAULT NULL,
  applications TEXT DEFAULT NULL,
  smiles TEXT DEFAULT NULL,
  inchi TEXT DEFAULT NULL,
  inchikey VARCHAR(50) DEFAULT NULL,
  ghs_hazards LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(ghs_hazards)),
  pubchem_cid INT(11) DEFAULT NULL,
  pubchem_fetched_at DATETIME DEFAULT NULL,
  supplier_url VARCHAR(500) DEFAULT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_cas (cas)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- A bottle of a chemical. added_by is a core user id.
CREATE TABLE IF NOT EXISTS lab_chemical_instances (
  id INT(11) NOT NULL AUTO_INCREMENT,
  chemical_id INT(11) NOT NULL,
  supplier VARCHAR(200) DEFAULT NULL,
  catalog_number VARCHAR(100) DEFAULT NULL,
  supplier_url VARCHAR(500) DEFAULT NULL,
  lot_number VARCHAR(100) DEFAULT NULL,
  gtin VARCHAR(20) DEFAULT NULL,
  barcode_raw VARCHAR(500) DEFAULT NULL,
  quantity DECIMAL(10,3) DEFAULT NULL,
  unit VARCHAR(20) DEFAULT NULL,
  location ENUM('RT','4C','-20C','-80C') NOT NULL DEFAULT 'RT',
  location_detail VARCHAR(200) DEFAULT NULL,
  expiry_date DATE DEFAULT NULL,
  notes TEXT DEFAULT NULL,
  added_by INT(11) DEFAULT NULL,
  added_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY chemical_id (chemical_id),
  CONSTRAINT lab_chemical_instances_chemical_fk FOREIGN KEY (chemical_id) REFERENCES lab_chemicals (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
