import { Global, Module } from '@nestjs/common';
import { CertificateService } from '../certificates/certificate.service.js';
import { LeaderboardService } from '../leaderboard/leaderboard.service.js';
import { ReferralService } from '../referrals/referral.service.js';

/**
 * Certificates, leaderboard and referrals (SPEC §2.7, §2.10, §2.11). Global because payments,
 * tests and ADMIN all report into them.
 */
@Global()
@Module({
  providers: [CertificateService, LeaderboardService, ReferralService],
  exports: [CertificateService, LeaderboardService, ReferralService],
})
export class EngagementModule {}
