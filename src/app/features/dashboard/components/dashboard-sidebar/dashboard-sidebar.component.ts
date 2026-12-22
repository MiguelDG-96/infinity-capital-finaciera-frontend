import { Component, signal, output, input, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { ThemeService } from '../../../../core/services/theme.service';
import { AuthService } from '../../../../core/services/auth.service';
import { NotificationService } from '../../../../core/services/notification.service';

interface MenuItem {
  label: string;
  icon: string;
  route: string;
  isReady: boolean;
}

@Component({
  selector: 'app-dashboard-sidebar',
  standalone: true,
  imports: [CommonModule, RouterLink, RouterLinkActive, LucideAngularModule],
  templateUrl: './dashboard-sidebar.component.html',
  styleUrl: './dashboard-sidebar.component.css',
})
export class DashboardSidebarComponent implements OnInit {
  private authService = inject(AuthService);
  public themeService = inject(ThemeService);
  private notificationService = inject(NotificationService);
  
  userData = this.authService.currentUserData;
  collapsed = signal(false);
  isOpen = input<boolean>(false);
  closeSidebar = output<void>();

  // Lista de módulos cargados desde el backend
  dynamicMenuItems = signal<MenuItem[]>([]);
  isLoading = signal(true);

  // Mapa de rutas del Backend -> Rutas de Angular
  private readonly ROUTE_MAP: Record<string, string> = {
    'home': '/dashboard',
    'billetera': '/dashboard/billetera',
    'creditos': '/dashboard/creditos/mis-creditos',
    'solicitar': '/dashboard/creditos/solicitar',
    'admin': '/dashboard/admin/solicitudes',
    'cartera': '/dashboard/admin/cartera',
    'tesoreria': '/dashboard/admin/tesoreria',
    'configuracion-tasas': '/dashboard/admin/tasas',
    'modulos': '/dashboard/admin/modulos',
    'seguridad': '/dashboard/admin/seguridad',
    'personal': '/dashboard/admin/personal',
    'admin/personal': '/dashboard/admin/personal',
    'reportes': '/dashboard/reportes',
    'estadisticas': '/dashboard/reportes',
    'ayuda': '/dashboard/admin/ayuda',
    'manual': '/dashboard/admin/ayuda',
    'cobranza': '/dashboard/admin/cobranza',
    'admin/cobranza': '/dashboard/admin/cobranza',
    '/dashboard/admin/cobranza': '/dashboard/admin/cobranza',
    'mapa-cobranza': '/dashboard/admin/mapa-cobranza',
    'admin/mapa-cobranza': '/dashboard/admin/mapa-cobranza',
    '/dashboard/admin/mapa-cobranza': '/dashboard/admin/mapa-cobranza',
    'calendario': '/dashboard/admin/calendario',
    'admin/calendario': '/dashboard/admin/calendario',
    '/dashboard/admin/calendario': '/dashboard/admin/calendario',
    // Rutas Inversionista
    'inversiones/home': '/dashboard/inversiones/home',
    'mis inversiones': '/dashboard/inversiones/mis-inversiones',
    'inversiones/mis-inversiones': '/dashboard/inversiones/mis-inversiones',
    'inversiones/simulador': '/dashboard/inversiones/simulador',
    'simulador': '/dashboard/inversiones/simulador',
    'inversiones/solicitar': '/dashboard/inversiones/solicitar'
  };

  ngOnInit() {
    this.cargarMenu();
  }

  cargarMenu() {
    this.isLoading.set(true);
    this.authService.getMisModulos().subscribe({
      next: (modulos) => {
        // Ordenamos los módulos según el campo 'orden' (0 si no tiene)
        modulos.sort((a, b) => (a.orden || 0) - (b.orden || 0));

        const items = modulos.map(m => {
          let route = this.ROUTE_MAP[m.ruta];
          
          // Coincidencia de respaldo por texto
          const lowerRuta = (m.ruta || '').toLowerCase();
          const lowerNombre = (m.nombre || '').toLowerCase();
          
          if (!route) {
            if (lowerRuta.includes('personal') || lowerNombre.includes('personal')) {
              route = '/dashboard/admin/personal';
            } else if (lowerRuta.includes('cartera') || lowerNombre.includes('cartera')) {
              route = '/dashboard/admin/cartera';
            } else if (lowerRuta.includes('ayuda') || lowerNombre.includes('manual')) {
              route = '/dashboard/admin/ayuda';
            } else if (lowerRuta.includes('mapa') || lowerNombre.includes('mapa')) {
              route = '/dashboard/admin/mapa-cobranza';
            } else if (lowerRuta.includes('cobranza') || lowerNombre.includes('cobranza')) {
              route = '/dashboard/admin/cobranza';
            } else if (lowerRuta.includes('calendario') || lowerNombre.includes('calendario')) {
              route = '/dashboard/admin/calendario';
            }
          }
          
          return {
            label: m.nombre,
            icon: this.mapIcon(m.icono),
            route: route || '/dashboard',
            isReady: !!route
          };
        });
        

        if (this.userData()?.rol === 'ROLE_ADMIN' || this.userData()?.rol === 'ROLE_TRABAJADOR') {
          if (!items.some(i => i.route === '/dashboard/admin/mapa-cobranza')) {
            items.push({
              label: 'Mapa de Cobranza',
              icon: 'map-pin',
              route: '/dashboard/admin/mapa-cobranza',
              isReady: true
            });
          }
        }

        if (this.userData()?.rol === 'ROLE_ADMIN') {
          // Calendario y otras opciones fijas (solo si no vinieron ya de la BD)
          if (!items.some(i => i.route === '/dashboard/admin/calendario')) {
            items.push({
              label: 'Calendario',
              icon: 'calendar-days',
              route: '/dashboard/admin/calendario',
              isReady: true
            });
          }
          items.push({
            label: 'Evaluar Cliente',
            icon: 'activity',
            route: '/dashboard/admin/evaluacion',
            isReady: true
          });
          items.push({
            label: 'Prospectos Inversionistas',
            icon: 'building',
            route: '/dashboard/admin/inversionistas',
            isReady: true
          });
          items.push({
            label: 'Control de IPs',
            icon: 'shield-alert',
            route: '/dashboard/admin/ips',
            isReady: true
          });
        }

        // Menú fijo para ROLE_INVERSIONISTA (si los módulos no vinieron del backend)
        if (this.userData()?.rol === 'ROLE_INVERSIONISTA' && items.length === 0) {
          items.push({ label: 'Mi Portal', icon: 'trending-up', route: '/dashboard/inversiones/home', isReady: true });
          items.push({ label: 'Mis Inversiones', icon: 'coins', route: '/dashboard/inversiones/mis-inversiones', isReady: true });
          items.push({ label: 'Simulador', icon: 'calculator', route: '/dashboard/inversiones/simulador', isReady: true });
          items.push({ label: 'Solicitar Inversión', icon: 'plus-circle', route: '/dashboard/inversiones/solicitar', isReady: true });
        }

        this.dynamicMenuItems.set(items);
        this.isLoading.set(false);
      },
      error: () => {
        this.isLoading.set(false);
      }
    });
  }

  private mapIcon(backendIcon: string): string {
    if (!backendIcon) return 'layers';
    const icon = backendIcon.replace('fas fa-', '').replace('fa-', '');
    const iconMap: Record<string, string> = {
      'home': 'home',
      'credit-card': 'credit-card',
      'shield-halved': 'file-text',
      'gears': 'settings',
      'lock': 'shield',
      'box': 'layers',
      'chart-pie': 'pie-chart',
      'chart-bar': 'bar-chart',
      'chart-line': 'trending-up',
      'coins': 'coins',
      'calculator': 'calculator',
      'circle-dollar-sign': 'circle-dollar-sign',
      // FontAwesome icons sin equivalente directo en Lucide
      'hand-holding-dollar': 'circle-dollar-sign',
      'hand-holding-usd':    'circle-dollar-sign',
      'money-bill':          'banknote',
      'money-bill-wave':     'banknote',
      'vault':               'landmark',
      'users-gear':          'user-cog',
      'wallet':              'wallet',
      'chart-column':        'bar-chart-2',
      'chart-mixed':         'trending-up'
    };
    return iconMap[icon] || icon;
  }

  getBadgeCount(route: string): number {
    if (route === '/dashboard/admin/tesoreria') {
      return this.notificationService.desembolsosPendientes().length;
    }
    if (route === '/dashboard/admin/solicitudes') {
      return this.notificationService.solicitudesPendientes().length;
    }
    return 0;
  }

  getInitials(): string {
    const name = this.userData()?.nombreCompleto || 'User';
    return name.split(' ').map(n => n[0]).slice(0, 2).join('').toUpperCase();
  }
}
