import {
  BadRequestException,
  Controller,
  Get,
  Inject,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { FlightSearchQuery, type FlightSearchResult } from '@skyops/domain';
import { FlightSearchResultDto } from './flight-search.dto.js';
import { FlightSearchService } from './flight-search.service.js';

@ApiTags('reservations')
@Controller('flights')
export class FlightSearchController {
  constructor(
    @Inject(FlightSearchService) private readonly search: FlightSearchService,
  ) {}

  @Get('search')
  @ApiOperation({
    summary: 'Search flights',
    description:
      'One-way or return. Direct flights plus one-stop connections through LOS. Prices are the cheapest fare with enough seats for the whole party.',
  })
  @ApiQuery({ name: 'from', example: 'LOS', description: 'Origin IATA code' })
  @ApiQuery({
    name: 'to',
    example: 'ABV',
    description: 'Destination IATA code',
  })
  @ApiQuery({
    name: 'date',
    example: '2027-01-15',
    description: 'Departure date, local',
  })
  @ApiQuery({ name: 'returnDate', required: false, example: '2027-01-18' })
  @ApiQuery({
    name: 'pax',
    required: false,
    example: 1,
    description: '1 to 9 passengers',
  })
  @ApiOkResponse({ type: FlightSearchResultDto })
  @ApiBadRequestResponse({
    description: 'Invalid query, or a date in the past',
  })
  find(@Query() raw: Record<string, unknown>): Promise<FlightSearchResult> {
    const parsed = FlightSearchQuery.safeParse(raw);
    if (!parsed.success) {
      throw new BadRequestException({
        status: 400,
        title: 'Invalid search',
        detail: parsed.error.issues.map((i) => i.message).join('; '),
        errors: parsed.error.issues.map((i) => ({
          path: i.path,
          message: i.message,
        })),
      });
    }
    return this.search.search(parsed.data);
  }
}
