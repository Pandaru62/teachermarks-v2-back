import {
  IsIn,
  IsString,
  MaxLength,
  IsNotEmpty,
  ValidateIf,
} from 'class-validator';

export class CreateNotificationDto {
  @IsNotEmpty()
  @IsString()
  @MaxLength(160)
  title: string;

  @IsNotEmpty()
  @IsString()
  @MaxLength(30000)
  message: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsIn(['TEACHER', 'STUDENT', 'ALL'])
  audience?: 'TEACHER' | 'STUDENT' | 'ALL';
}
