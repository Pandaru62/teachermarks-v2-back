import { TrimesterEnum } from 'prisma/generated/browser';
import {
  IsArray,
  IsBoolean,
  ValidateIf,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { Decimal } from 'prisma/generated/internal/prismaNamespace';
import { Type } from 'class-transformer';
import { CreateTestSkillDto } from './create-test.dto';

export class UpdateTestDto {
  @IsNotEmpty()
  @IsString()
  name: string;

  @IsString()
  description: string;

  @IsInt()
  schoolClassId: number;

  @IsNotEmpty()
  date: Date;

  @IsNotEmpty()
  @IsEnum(TrimesterEnum)
  trimester: TrimesterEnum;

  @IsNotEmpty()
  @IsNumber()
  scale: number;

  @IsNotEmpty()
  @IsNumber()
  coefficient: Decimal;

  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  isBonus?: boolean;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateTestSkillDto)
  skills: CreateTestSkillDto[];

  @IsOptional()
  @IsNumber()
  testTagId: number | null;
}
