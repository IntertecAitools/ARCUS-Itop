import { createPool, type Pool, type PoolOptions } from "mysql2/promise";

/**
 * Every connection to the BFF's own database is opened here.
 *
 * MySQL 8 users sign in with caching_sha2_password. When the server does not
 * remember the user (after every database restart) and the connection has no
 * TLS, the password goes encrypted with the server's public key, which the
 * client first has to ask for. mysql2 3.26 and later refuse to ask unless
 * allowPublicKeyRetrieval is set, and the BFF then does not start.
 *
 * Asking is safe while nobody can sit between the BFF and the database: in our
 * deployments both are on one private container network. A database reached over
 * a network others share should be given `ssl` here; the key is then never asked
 * for and this option has no effect.
 */
export function createDbPool(options: PoolOptions): Pool {
  return createPool({ allowPublicKeyRetrieval: true, ...options });
}
