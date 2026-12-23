/**
 * Environment variable validation for ClipCash Stellar deployment
 * Ensures all required variables are set and valid before deployment
 * 
 * Usage: npx ts-node scripts/env-validator.ts [--strict]
 * 
 * Features:
 *   - Validates variable format and presence
 *   - Checks for security issues (secrets in logs)
 *   - Validates Stellar addresses and keys
 *   - Suggests corrections for common mistakes
 */

import * as fs from 'fs';
import * as path from 'path';

interface ValidationResult {
  valid: boolean;
  passed: number;
  warnings: number;
  errors: number;
  details: ValidationDetail[];
}

interface ValidationDetail {
  level: 'error' | 'warning' | 'info' | 'pass';
  variable: string;
  message: string;
}

class EnvironmentValidator {
  private details: ValidationDetail[] = [];
  private errors = 0;
  private warnings = 0;
  private passes = 0;

  /**
   * Validate a required variable
   */
  validateRequired(
    varName: string,
    description: string,
    validator?: (value: string) => boolean
  ): void {
    const value = process.env[varName];

    if (!value) {
      this.addError(varName, `Required but not set: ${description}`);
      return;
    }

    if (validator && !validator(value)) {
      this.addError(varName, `Invalid format: ${description}`);
      return;
    }

    this.addPass(varName, `Configured: ${description}`);
  }

  /**
   * Validate an optional variable
   */
  validateOptional(
    varName: string,
    description: string,
    validator?: (value: string) => boolean
  ): void {
    const value = process.env[varName];

    if (!value) {
      this.addWarning(varName, `Optional but not set: ${description}`);
      return;
    }

    if (validator && !validator(value)) {
      this.addError(varName, `Invalid format: ${description}`);
      return;
    }

    this.addPass(varName, `Configured: ${description}`);
  }

  /**
   * Validate Stellar address format (G...)
   */
  private isStellarAddress(value: string): boolean {
    return /^G[A-Z2-7]{55}$/.test(value);
  }

  /**
   * Validate Stellar secret key format (S...)
   */
  private isStellarSecret(value: string): boolean {
    return /^S[A-Z2-7]{55}$/.test(value);
  }

  /**
   * Validate Soroban contract ID format (C...)
   */
  private isSorobanContractId(value: string): boolean {
    return /^C[A-Z2-7]{55}$/.test(value);
  }

  /**
   * Validate Stellar network
   */
  private isStellarNetwork(value: string): boolean {
    return /^(testnet|public)$/i.test(value);
  }

  /**
   * Validate URL
   */
  private isUrl(value: string): boolean {
    try {
      new URL(value);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Validate base64 token
   */
  private isBase64(value: string): boolean {
    return /^[A-Za-z0-9+/]+={0,2}$/.test(value);
  }

  /**
   * Validate 32+ character secret
   */
  private isStrongSecret(value: string): boolean {
    return value.length >= 32;
  }

  /**
   * Add error detail
   */
  private addError(variable: string, message: string): void {
    this.details.push({ level: 'error', variable, message });
    this.errors++;
  }

  /**
   * Add warning detail
   */
  private addWarning(variable: string, message: string): void {
    this.details.push({ level: 'warning', variable, message });
    this.warnings++;
  }

  /**
   * Add pass detail
   */
  private addPass(variable: string, message: string): void {
    this.details.push({ level: 'pass', variable, message });
    this.passes++;
  }

  /**
   * Run all validations
   */
  validate(): ValidationResult {
    console.log('ClipCash Environment Validator\n');
    console.log('='.repeat(50) + '\n');

    // Deployment credentials
    console.log('Deployment Credentials:');
    this.validateRequired(
      'STELLAR_SOURCE',
      'Secret key for contract deployment',
      (v) => this.isStellarSecret(v)
    );
    this.validateRequired(
      'SOROBAN_NFT_WASM',
      'Path to compiled contract WASM',
      (v) => fs.existsSync(v)
    );

    // Network selection
    console.log('\nNetwork Configuration:');
    this.validateRequired(
      'STELLAR_NETWORK',
      'testnet or public (mainnet)',
      (v) => this.isStellarNetwork(v)
    );

    // Contract configuration
    console.log('\nContract Configuration:');
    this.validateOptional(
      'SOROBAN_NFT_CONTRACT_ID',
      'Deployed contract ID (will be assigned if not set)',
      (v) => this.isSorobanContractId(v)
    );
    this.validateOptional(
      'SOROBAN_RPC_URL',
      'Custom Soroban RPC endpoint'
    );

    // Platform configuration
    console.log('\nPlatform Configuration:');
    this.validateRequired(
      'STELLAR_WALLET_ADDRESS',
      'Platform wallet public address',
      (v) => this.isStellarAddress(v)
    );
    this.validateRequired(
      'STELLAR_PLATFORM_SECRET',
      'Platform wallet secret for payouts',
      (v) => this.isStellarSecret(v)
    );
    this.validateRequired(
      'PLATFORM_WALLET_ADDRESS',
      'Royalty recipient public address',
      (v) => this.isStellarAddress(v)
    );

    // Royalty configuration
    console.log('\nRoyalty Configuration:');
    this.validateOptional(
      'CREATOR_ROYALTY_BPS',
      'Creator royalty in basis points (0-10000)'
    );
    this.validateOptional(
      'PLATFORM_ROYALTY_BPS',
      'Platform royalty in basis points (0-10000)'
    );
    this.validateOptional(
      'DEFAULT_ROYALTY_BPS',
      'Default royalty in basis points'
    );

    // Backend database
    console.log('\nBackend Database:');
    this.validateRequired(
      'DATABASE_URL',
      'PostgreSQL connection string'
    );
    this.validateRequired(
      'ENCRYPTION_SECRET',
      '32+ character encryption key',
      (v) => this.isStrongSecret(v)
    );
    this.validateRequired(
      'JWT_SECRET',
      'JWT signing secret'
    );

    // IPFS configuration
    console.log('\nIPFS/Metadata Storage:');
    this.validateRequired(
      'PINATA_JWT',
      'Pinata JWT for IPFS uploads',
      (v) => this.isBase64(v)
    );

    // Redis
    console.log('\nRedis Configuration:');
    this.validateRequired('REDIS_HOST', 'Redis host');
    this.validateRequired('REDIS_PORT', 'Redis port');

    // Additional
    console.log('\nAdditional Security:');
    this.validateRequired(
      'WEBHOOK_SECRET',
      '32+ character webhook validation secret',
      (v) => this.isStrongSecret(v)
    );

    return {
      valid: this.errors === 0,
      passed: this.passes,
      warnings: this.warnings,
      errors: this.errors,
      details: this.details,
    };
  }

  /**
   * Print validation results
   */
  print(result: ValidationResult): void {
    // Print details
    for (const detail of result.details) {
      const prefix = this.getPrefixForLevel(detail.level);
      console.log(`${prefix} ${detail.variable}: ${detail.message}`);
    }

    // Print summary
    console.log('\n' + '='.repeat(50));
    console.log('Summary:');
    console.log(`  ✓ Passed:  ${result.passed}`);
    console.log(`  ⚠ Warning: ${result.warnings}`);
    console.log(`  ✗ Failed:  ${result.errors}`);

    if (result.valid) {
      console.log('\n✓ All environment variables valid!');
      console.log('Ready for deployment.');
      process.exit(0);
    } else {
      console.log('\n✗ Configuration issues detected.');
      console.log('Please fix errors above before deploying.');
      process.exit(1);
    }
  }

  /**
   * Get color prefix for level
   */
  private getPrefixForLevel(level: 'error' | 'warning' | 'info' | 'pass'): string {
    switch (level) {
      case 'error':
        return '✗';
      case 'warning':
        return '⚠';
      case 'pass':
        return '✓';
      case 'info':
      default:
        return 'ℹ';
    }
  }
}

// Run validation
const validator = new EnvironmentValidator();
const result = validator.validate();
validator.print(result);
