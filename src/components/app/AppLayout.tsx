import { PropsWithChildren } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import AppSidebar from "./AppSidebar";
import AvatarMenu from "./AvatarMenu";
import { LanguageToggle } from "@/components/ui/language-toggle";
import NotificationBell from "./NotificationBell";
import { Toaster } from "@/components/ui/toaster";
import { useAuth } from "@/contexts/AuthContext";
import { useStaleProcessingWatcher } from "@/hooks/useStaleProcessingWatcher";
import LocationPermissionBanner from "./LocationPermissionBanner";

export default function AppLayout({
  children
}: PropsWithChildren) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const location = useLocation();

  // UI-only watcher: emails help@finnavigatorai.com when a case is stuck >=3h in Processing
  useStaleProcessingWatcher();

  const getPageName = () => {
    const path = location.pathname;
    if (path === '/app/dashboard') return 'Dashboard';
    if (path === '/app/cases' || path === '/app/cases/') return 'Cases';
    if (path === '/app/cases/new') return 'New Case';
    if (/^\/app\/cases\/[^/]+\/results/.test(path)) return 'Analysis Results';
    if (/^\/app\/cases\/[^/]+\/upload/.test(path)) return 'Upload Files';
    if (/^\/app\/cases\/[^/]+\/review/.test(path)) return 'Review Data';
    if (/^\/app\/cases\/[^/]+$/.test(path)) return 'Case Preview';
    if (path === '/app/account') return 'Account';
    if (path === '/app/admin/cases') return 'Admin Cases';
    if (path === '/app/admin/users') return 'Admin Users';
    if (path === '/app/support/raise-ticket') return 'Raise Ticket';
    return 'Dashboard';
  };

  // Extract organization name from user metadata or email domain
  const getOrganizationName = () => {
    const meta = user?.user_metadata as any;
    if (meta?.organization_name) return meta.organization_name as string;
    if (meta?.organization) return meta.organization as string;
    // Fallback to email domain
    if (user?.email) {
      const domain = user.email.split('@')[1];
      const base = domain.split('.')[0];
      return base.charAt(0).toUpperCase() + base.slice(1);
    }
    return t('common.organization');
  };

  return (
    <SidebarProvider>
      <div className="flex min-h-screen w-full">
        <AppSidebar />
        <div className="flex-1 flex flex-col min-w-0">
          <header className="h-12 flex items-center justify-between border-b bg-background/80 backdrop-blur supports-[backdrop-filter]:bg-background/60 px-4">
            <div className="flex items-center gap-4">
              <SidebarTrigger className="p-2 hover:bg-muted rounded-md transition-colors" />
              <div className="flex items-center gap-3">
                <div className="text-base md:text-xl font-bold tracking-tight">{getOrganizationName()}</div>
                <div className="hidden sm:block text-xs md:text-sm text-muted-foreground font-medium">{getPageName()}</div>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <NotificationBell />
              <LanguageToggle />
              <AvatarMenu />
            </div>
          </header>
          <main className="flex-1 p-4 md:p-6 w-full">
            <LocationPermissionBanner />
            {children}
          </main>
        </div>
      </div>
      <Toaster />
    </SidebarProvider>
  );
}