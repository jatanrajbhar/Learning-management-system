import { Global, Injectable, Module } from '@nestjs/common';

/**
 * The time source for rules that depend on real elapsed time (SPEC §2.5). Tests replace `now`
 * to move time forward without waiting.
 */
@Injectable()
export class Clock {
  now(): number {
    return Date.now();
  }
}

@Global()
@Module({ providers: [Clock], exports: [Clock] })
export class ClockModule {}
