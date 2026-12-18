import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { MintNftDto } from './mint-nft.dto';
import { CreateMintDto } from './mint-clip.dto';
import { CreateMintPreparationDto } from './prepare-mint.dto';
import { BatchMintDto, BatchMintResponseDto } from './batch-mint.dto';
import {
  NftMintResponseDto,
  NftPrepareMintResponseDto,
  RoyaltyRecipientDto,
} from './nft-swagger.dto';

const VALID_CREATOR =
  'GC6XOTK6L6LGBKIWH3IRUZPVUY4COGEMW4J5YINOSPKO27YKTUUHTZF3';
const VALID_COLLAB =
  'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN';

describe('RoyaltyRecipientDto & Mint DTO Swagger documentation (#1434)', () => {
  describe('DTO validation', () => {
    it('validates a valid RoyaltyRecipientDto', async () => {
      const dto = plainToInstance(RoyaltyRecipientDto, {
        wallet: VALID_COLLAB,
        bps: 250,
        label: 'collaborator',
      });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('rejects invalid Stellar address and negative bps in RoyaltyRecipientDto', async () => {
      const dto = plainToInstance(RoyaltyRecipientDto, {
        wallet: 'NOT_A_STELLAR_ADDRESS',
        bps: -10,
        label: '',
      });
      const errors = await validate(dto);
      const props = errors.map((e) => e.property);
      expect(props).toContain('wallet');
      expect(props).toContain('bps');
      expect(props).toContain('label');
    });

    it('validates MintNftDto with multiple royalty recipients', async () => {
      const dto = plainToInstance(MintNftDto, {
        clipId: 42,
        creatorWallet: VALID_CREATOR,
        royaltyBps: 800,
        platformRoyaltyBps: 100,
        recipients: [
          { wallet: VALID_COLLAB, bps: 200, label: 'collaborator' },
        ],
      });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('validates CreateMintDto and CreateMintPreparationDto with recipients array', async () => {
      const createDto = plainToInstance(CreateMintDto, {
        clipId: '42',
        creatorWallet: VALID_CREATOR,
        recipients: [{ wallet: VALID_COLLAB, bps: 300, label: 'co-creator' }],
      });
      expect(await validate(createDto)).toHaveLength(0);

      const prepareDto = plainToInstance(CreateMintPreparationDto, {
        clipId: 42,
        walletAddress: VALID_CREATOR,
        royaltyBps: 800,
        recipients: [{ wallet: VALID_COLLAB, bps: 300, label: 'co-creator' }],
      });
      expect(await validate(prepareDto)).toHaveLength(0);
    });
  });

  describe('OpenAPI / Swagger schemas', () => {
    async function buildSchemas() {
      const moduleRef = await Test.createTestingModule({
        controllers: [],
        providers: [],
      }).compile();
      const app = moduleRef.createNestApplication();
      await app.init();

      const document = SwaggerModule.createDocument(
        app,
        new DocumentBuilder().setTitle('Clips API').build(),
        {
          extraModels: [
            RoyaltyRecipientDto,
            MintNftDto,
            CreateMintDto,
            CreateMintPreparationDto,
            BatchMintDto,
            BatchMintResponseDto,
            NftMintResponseDto,
            NftPrepareMintResponseDto,
          ],
        },
      );

      await app.close();
      return document.components?.schemas ?? {};
    }

    it('documents RoyaltyRecipientDto object schema with wallet, bps, and label', async () => {
      const schemas = await buildSchemas();
      const recipientSchema = schemas.RoyaltyRecipientDto as Record<string, any>;

      expect(recipientSchema).toBeDefined();
      expect(recipientSchema.properties.wallet).toBeDefined();
      expect(recipientSchema.properties.bps).toMatchObject({
        minimum: 0,
        maximum: 10000,
      });
      expect(recipientSchema.properties.label).toBeDefined();
      expect(recipientSchema.properties.label.enum).toBeUndefined();
    });

    it('documents royalty recipient arrays on MintNftDto, CreateMintDto, CreateMintPreparationDto, BatchMintDto, NftMintResponseDto, and NftPrepareMintResponseDto', async () => {
      const schemas = await buildSchemas();
      const expectedItemRef = '#/components/schemas/RoyaltyRecipientDto';

      for (const [modelName, propName] of [
        ['MintNftDto', 'recipients'],
        ['CreateMintDto', 'recipients'],
        ['CreateMintPreparationDto', 'recipients'],
        ['BatchMintDto', 'recipients'],
        ['BatchMintResponseDto', 'royalties'],
        ['NftMintResponseDto', 'royalties'],
        ['NftPrepareMintResponseDto', 'royalties'],
      ] as const) {
        const modelSchema = schemas[modelName] as Record<string, any>;
        expect(modelSchema).toBeDefined();
        const prop = modelSchema.properties?.[propName];
        expect(prop).toBeDefined();
        expect(prop.type).toBe('array');
        expect(prop.items?.$ref).toBe(expectedItemRef);
      }
    });
  });
});
