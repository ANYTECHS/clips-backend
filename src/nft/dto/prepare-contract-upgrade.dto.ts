import { IsNotEmpty, IsString, Matches } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class PrepareContractUpgradeDto {
  @ApiProperty({
    description: 'Stellar wallet address of the contract owner that will sign',
    example: 'GADMIN6L6LGBKIWH3IRUZPVUY4COGEMW4J5YINOSPKO27YKTUUHTZF3',
  })
  @IsString()
  @IsNotEmpty()
  adminAddress: string;

  @ApiProperty({
    description:
      'Hash of the already-uploaded replacement WASM (32 bytes, 64 hex characters)',
    example: 'a'.repeat(64),
  })
  @IsString()
  @Matches(/^[0-9a-fA-F]{64}$/, {
    message: 'wasmHash must be 64 hexadecimal characters',
  })
  wasmHash: string;
}
