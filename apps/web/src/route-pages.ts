import { lazy } from 'react';

export const CalendarPage = lazy(() =>
  import('./pages/calendar-page.js').then((module) => ({
    default: module.CalendarPage,
  })),
);
export const DashboardPage = lazy(() =>
  import('./pages/dashboard-page.js').then((module) => ({
    default: module.DashboardPage,
  })),
);
export const ClassroomDisplayPage = lazy(() =>
  import('./pages/classroom-display-page.js').then((module) => ({
    default: module.ClassroomDisplayPage,
  })),
);
export const GoLinkPage = lazy(() =>
  import('./pages/go-link-page.js').then((module) => ({
    default: module.GoLinkPage,
  })),
);
export const CampaignUnsubscribePage = lazy(() =>
  import('./pages/campaign-unsubscribe-page.js').then((module) => ({
    default: module.CampaignUnsubscribePage,
  })),
);
export const NotificationUnsubscribePage = lazy(() =>
  import('./pages/campaign-unsubscribe-page.js').then((module) => ({
    default: module.NotificationUnsubscribePage,
  })),
);
export const InvitationEmailStopPage = lazy(() =>
  import('./pages/campaign-unsubscribe-page.js').then((module) => ({
    default: module.InvitationEmailStopPage,
  })),
);
export const ApplicationReferencePage = lazy(() =>
  import('./pages/application-reference-page.js').then((module) => ({
    default: module.ApplicationReferencePage,
  })),
);
export const EventInvitationPage = lazy(() =>
  import('./pages/event-invitation-page.js').then((module) => ({
    default: module.EventInvitationPage,
  })),
);
export const ProgramInvitationPage = lazy(() =>
  import('./pages/program-invitation-page.js').then((module) => ({
    default: module.ProgramInvitationPage,
  })),
);
export const PublicProgramInvitationPage = lazy(() =>
  import('./pages/program-invitation-page.js').then((module) => ({
    default: module.PublicProgramInvitationPage,
  })),
);
export const PublicEventPage = lazy(() =>
  import('./pages/public-event-page.js').then((module) => ({
    default: module.PublicEventPage,
  })),
);
export const PublicCredentialPage = lazy(() =>
  import('./pages/public-credential-page.js').then((module) => ({
    default: module.PublicCredentialPage,
  })),
);
export const PublicProgramPage = lazy(() =>
  import('./pages/public-program-page.js').then((module) => ({
    default: module.PublicProgramPage,
  })),
);
export const PublicProgramsPage = lazy(() =>
  import('./pages/public-programs-page.js').then((module) => ({
    default: module.PublicProgramsPage,
  })),
);
export const SharedOfferingPage = lazy(() =>
  import('./pages/shared-offering-page.js').then((module) => ({
    default: module.SharedOfferingPage,
  })),
);
export const ProgramEmailStopPage = lazy(() =>
  import('./pages/campaign-unsubscribe-page.js').then((module) => ({
    default: module.ProgramEmailStopPage,
  })),
);
export const PublicWebsite = lazy(() =>
  import('./pages/public-website-page.js').then((module) => ({
    default: module.PublicWebsite,
  })),
);
export const PublicWebsitePage = lazy(() =>
  import('./pages/public-website-page.js').then((module) => ({
    default: module.PublicWebsitePage,
  })),
);
export const AuthCallbackPage = lazy(() =>
  import('./pages/auth-callback-page.js').then((module) => ({
    default: module.AuthCallbackPage,
  })),
);

export const IntelligencePage = lazy(() =>
  import('./pages/intelligence-page.js').then((module) => ({
    default: module.IntelligencePage,
  })),
);
export const ReportCenterPage = lazy(() =>
  import('./pages/intelligence-page.js').then((module) => ({
    default: module.ReportCenterPage,
  })),
);
export const StandardReportPage = lazy(() =>
  import('./pages/intelligence-page.js').then((module) => ({
    default: module.StandardReportPage,
  })),
);
export const LaunchEntryPage = lazy(() =>
  import('./pages/launch-page.js').then((module) => ({
    default: module.LaunchEntryPage,
  })),
);
export const LaunchStudioPage = lazy(() =>
  import('./pages/launch-studio-page.js').then((module) => ({
    default: module.LaunchStudioPage,
  })),
);
export const NewProgramStudioPage = lazy(() =>
  import('./pages/program-studio-page.js').then((module) => ({
    default: module.NewProgramStudioPage,
  })),
);
export const ProgramStudioPage = lazy(() =>
  import('./pages/program-studio-page.js').then((module) => ({
    default: module.ProgramStudioPage,
  })),
);
export const LaunchWorkspacePage = lazy(() =>
  import('./pages/launch-page.js').then((module) => ({
    default: module.LaunchWorkspacePage,
  })),
);
export const CampaignDetailPage = lazy(() =>
  import('./pages/campaigns-page.js').then((module) => ({
    default: module.CampaignDetailPage,
  })),
);
export const WebsiteBrandPage = lazy(() =>
  import('./pages/website-brand-page.js').then((module) => ({
    default: module.WebsiteBrandPage,
  })),
);
export const WebsiteTemplatesPage = lazy(() =>
  import('./pages/website-templates-page.js').then((module) => ({
    default: module.WebsiteTemplatesPage,
  })),
);
export const ProfessionalServicesPage = lazy(() =>
  import('./pages/professional-services-page.js').then((module) => ({
    default: module.ProfessionalServicesPage,
  })),
);
export const OrganizationInvoicePage = lazy(() =>
  import('./pages/organization-billing-page.js').then((module) => ({
    default: module.OrganizationInvoicePage,
  })),
);

export const LearningHoursPage = lazy(() =>
  import('./pages/learning-hours-page.js').then((module) => ({
    default: module.LearningHoursPage,
  })),
);
export const AttendancePage = lazy(() =>
  import('./pages/attendance-page.js').then((module) => ({
    default: module.AttendancePage,
  })),
);
export const AssessmentScoringPage = lazy(() =>
  import('./pages/assessment-scoring-page.js').then((module) => ({
    default: module.AssessmentScoringPage,
  })),
);
export const ClassDetailPage = lazy(() =>
  import('./pages/class-detail.js').then((module) => ({
    default: module.ClassDetailPage,
  })),
);
export const StudyGroupGuardianPage = lazy(() =>
  import('./pages/study-group-guardian-page.js').then((module) => ({
    default: module.StudyGroupGuardianPage,
  })),
);
export const ClassWorkspacePage = lazy(() =>
  import('./pages/class-workspace-page.js').then((module) => ({
    default: module.ClassWorkspacePage,
  })),
);
export const ClassesPage = lazy(() =>
  import('./pages/classes.js').then((module) => ({
    default: module.ClassesPage,
  })),
);
export const ConferencesPage = lazy(() =>
  import('./pages/conferences-page.js').then((module) => ({
    default: module.ConferencesPage,
  })),
);
export const CurriculumPage = lazy(() =>
  import('./pages/curriculum.js').then((module) => ({
    default: module.CurriculumPage,
  })),
);
export const DeploymentDetailPage = lazy(() =>
  import('./pages/deployment-detail.js').then((module) => ({
    default: module.DeploymentDetailPage,
  })),
);
export const DiscoveryPage = lazy(() =>
  import('./pages/discovery-page.js').then((module) => ({
    default: module.DiscoveryPage,
  })),
);
export const DiscoveryDetailPage = lazy(() =>
  import('./pages/discovery-detail-page.js').then((module) => ({
    default: module.DiscoveryDetailPage,
  })),
);
export const EnrollmentsPage = lazy(() =>
  import('./pages/enrollments.js').then((module) => ({
    default: module.EnrollmentsPage,
  })),
);
export const FacilitatorSessionPage = lazy(() =>
  import('./pages/facilitator-session-page.js').then((module) => ({
    default: module.FacilitatorSessionPage,
  })),
);
export const InstitutionalPeoplePage = lazy(() =>
  import('./pages/institutional-people-page.js').then((module) => ({
    default: module.InstitutionalPeoplePage,
  })),
);
export const MyPeoplePage = lazy(() =>
  import('./pages/my-people-page.js').then((module) => ({
    default: module.MyPeoplePage,
  })),
);
export const FamilyPage = lazy(() =>
  import('./pages/family-page.js').then((module) => ({
    default: module.FamilyPage,
  })),
);
export const PersonRecordPage = lazy(() =>
  import('./pages/person-record-page.js').then((module) => ({
    default: module.PersonRecordPage,
  })),
);
export const SiteSettingsPage = lazy(() =>
  import('./pages/site-settings-page.js').then((module) => ({
    default: module.SiteSettingsPage,
  })),
);
export const MyLearningPage = lazy(() =>
  import('./pages/my-learning-page.js').then((module) => ({
    default: module.MyLearningPage,
  })),
);
export const ClassroomConnectPage = lazy(() =>
  import('./pages/classroom-connect-page.js').then((module) => ({
    default: module.ClassroomConnectPage,
  })),
);
export const ReportCardsPage = lazy(() =>
  import('./pages/award-records-page.js').then((module) => ({
    default: module.ReportCardsPage,
  })),
);
export const DeploymentCredentialAdministrationPage = lazy(() =>
  import('./pages/deployment-credential-administration-page.js').then(
    (module) => ({
      default: module.DeploymentCredentialAdministrationPage,
    }),
  ),
);
export const ClassCredentialAdministrationPage = lazy(() =>
  import('./pages/class-credential-administration-page.js').then((module) => ({
    default: module.ClassCredentialAdministrationPage,
  })),
);
export const CredentialWalletPage = lazy(() =>
  import('./pages/award-records-page.js').then((module) => ({
    default: module.CredentialWalletPage,
  })),
);
export const LearnerRecordsPage = lazy(() =>
  import('./pages/learner-records-page.js').then((module) => ({
    default: module.LearnerRecordsPage,
  })),
);
export const SurveyInvitationPage = lazy(() =>
  import('./pages/survey-invitation-page.js').then((module) => ({
    default: module.SurveyInvitationPage,
  })),
);
export const LearnerWorkPage = lazy(() =>
  import('./pages/learner-work-page.js').then((module) => ({
    default: module.LearnerWorkPage,
  })),
);
export const FamilyClassGradesPage = lazy(() =>
  import('./pages/learner-work-page.js').then((module) => ({
    default: module.FamilyClassGradesPage,
  })),
);
export const InternalMessagesPage = lazy(() =>
  import('./pages/internal-messages-page.js').then((module) => ({
    default: module.InternalMessagesPage,
  })),
);
export const ClassAnnouncementsPage = lazy(() =>
  import('./pages/class-announcements-page.js').then((module) => ({
    default: module.ClassAnnouncementsPage,
  })),
);
export const OrganizationAlertPage = lazy(() =>
  import('./pages/organization-alerts-page.js').then((module) => ({
    default: module.OrganizationAlertPage,
  })),
);
export const NotificationsPage = lazy(() =>
  import('./pages/notifications-page.js').then((module) => ({
    default: module.NotificationsPage,
  })),
);
export const OrganizationPage = lazy(() =>
  import('./pages/organization-page.js').then((module) => ({
    default: module.OrganizationPage,
  })),
);
export const OrganizationsPage = lazy(() =>
  import('./pages/organizations-page.js').then((module) => ({
    default: module.OrganizationsPage,
  })),
);
export const OverviewPage = lazy(() =>
  import('./pages/overview.js').then((module) => ({
    default: module.OverviewPage,
  })),
);
export const AskPage = lazy(() =>
  import('./pages/ask-page.js').then((module) => ({
    default: module.AskPage,
  })),
);
export const AskSettingsPage = lazy(() =>
  import('./pages/ask-settings-page.js').then((module) => ({
    default: module.AskSettingsPage,
  })),
);
export const LaunchApprovalsPage = lazy(() =>
  import('./pages/launch-approvals-page.js').then((module) => ({
    default: module.LaunchApprovalsPage,
  })),
);
export const PlatformAccountsPage = lazy(() =>
  import('./pages/platform-accounts-page.js').then((module) => ({
    default: module.PlatformAccountsPage,
  })),
);
export const RegistrationPage = lazy(() =>
  import('./pages/registration-page.js').then((module) => ({
    default: module.RegistrationPage,
  })),
);
export const RegistrarPage = lazy(() =>
  import('./pages/registrar-page.js').then((module) => ({
    default: module.RegistrarPage,
  })),
);
export const StaffClassWorkspacePage = lazy(() =>
  import('./pages/staff-class-workspace-page.js').then((module) => ({
    default: module.StaffClassWorkspacePage,
  })),
);
export const StudentServicesPage = lazy(() =>
  import('./pages/student-services-page.js').then((module) => ({
    default: module.StudentServicesPage,
  })),
);
export const SafeguardingWorkspacePage = lazy(() =>
  import('./pages/safeguarding-workspace-page.js').then((module) => ({
    default: module.SafeguardingWorkspacePage,
  })),
);
export const PersonalStudentCarePage = lazy(() =>
  import('./pages/student-care-page.js').then((module) => ({
    default: module.PersonalStudentCarePage,
  })),
);
export const StaffStudentCarePage = lazy(() =>
  import('./pages/student-care-page.js').then((module) => ({
    default: module.StaffStudentCarePage,
  })),
);
export const DocumentsPage = lazy(() =>
  import('./pages/documents-page.js').then((module) => ({
    default: module.DocumentsPage,
  })),
);
export const WorkQueuePage = lazy(() =>
  import('./pages/work-queue-page.js').then((module) => ({
    default: module.WorkQueuePage,
  })),
);
export const TeachingDashboardPage = lazy(() =>
  import('./pages/teaching-dashboard-page.js').then((module) => ({
    default: module.TeachingDashboardPage,
  })),
);
export const PersonalCalendarEventPage = lazy(() =>
  import('./pages/personal-calendar-event-page.js').then((module) => ({
    default: module.PersonalCalendarEventPage,
  })),
);
export const OrganizationEventPage = lazy(() =>
  import('./pages/organization-event-page.js').then((module) => ({
    default: module.OrganizationEventPage,
  })),
);
export const ProfessionalProfilePage = lazy(() =>
  import('./pages/professional-profile-page.js').then((module) => ({
    default: module.ProfessionalProfilePage,
  })),
);

export const AccountSettingsPage = lazy(() =>
  import('./pages/account-settings-page.js').then((module) => ({
    default: module.AccountSettingsPage,
  })),
);
export const PurchaseReturnPage = lazy(() =>
  import('./pages/purchase-return-page.js').then((module) => ({
    default: module.PurchaseReturnPage,
  })),
);
export const OfferingPricesPage = lazy(() =>
  import('./pages/offering-prices-page.js').then((module) => ({
    default: module.OfferingPricesPage,
  })),
);
export const MyPurchaseReceiptPage = lazy(() =>
  import('./pages/my-purchases-page.js').then((module) => ({
    default: module.MyPurchaseReceiptPage,
  })),
);

export const PublicDocumentPage = lazy(() =>
  import('./pages/public-document-page.js').then((module) => ({
    default: module.PublicDocumentPage,
  })),
);
export const OperationsPage = lazy(() =>
  import('./pages/operations-page.js').then((module) => ({
    default: module.OperationsPage,
  })),
);
export const AccountStartPage = lazy(() =>
  import('./pages/account-start-page.js').then((module) => ({
    default: module.AccountStartPage,
  })),
);
export const FamilyStartPage = lazy(() =>
  import('./pages/account-start-page.js').then((module) => ({
    default: module.FamilyStartPage,
  })),
);
export const SiteNewPage = lazy(() =>
  import('./pages/site-new-page.js').then((module) => ({
    default: module.SiteNewPage,
  })),
);
export const MarketplacePage = lazy(() =>
  import('./pages/marketplace-page.js').then((module) => ({
    default: module.MarketplacePage,
  })),
);
export const MarketplaceListingPage = lazy(() =>
  import('./pages/marketplace-listing-page.js').then((module) => ({
    default: module.MarketplaceListingPage,
  })),
);
export const ProgramRecordPage = lazy(() =>
  import('./pages/program-record-page.js').then((module) => ({
    default: module.ProgramRecordPage,
  })),
);
export const CurriculumCollectionPage = lazy(() =>
  import('./pages/curriculum-collection-page.js').then((module) => ({
    default: module.CurriculumCollectionPage,
  })),
);
export const CurriculumRecordPage = lazy(() =>
  import('./pages/curriculum-record-page.js').then((module) => ({
    default: module.CurriculumRecordPage,
  })),
);
export const FieldTripsPage = lazy(() =>
  import('./pages/field-trips-page.js').then((module) => ({
    default: module.FieldTripsPage,
  })),
);
export const SchoolYearSetupPage = lazy(() =>
  import('./pages/school-year-setup-page.js').then((module) => ({
    default: module.SchoolYearSetupPage,
  })),
);
export const LearningCourseChangesPage = lazy(() =>
  import('./pages/learning-school-page.js').then((module) => ({
    default: module.LearningCourseChangesPage,
  })),
);
export const LearnerFieldTripsPage = lazy(() =>
  import('./pages/field-trips-page.js').then((module) => ({
    default: module.LearnerFieldTripsPage,
  })),
);
export const LearnerHomePage = lazy(() =>
  import('./pages/learner-home-page.js').then((module) => ({
    default: module.LearnerHomePage,
  })),
);
export const FamilyHomePage = lazy(() =>
  import('./pages/family-home-page.js').then((module) => ({
    default: module.FamilyHomePage,
  })),
);
export const RegistrarHomePage = lazy(() =>
  import('./pages/registrar-home-page.js').then((module) => ({
    default: module.RegistrarHomePage,
  })),
);
export const SiteLeaderHomePage = lazy(() =>
  import('./pages/site-leader-home-page.js').then((module) => ({
    default: module.SiteLeaderHomePage,
  })),
);
