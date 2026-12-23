import { Component, OnInit, OnDestroy, AfterViewInit, inject, ChangeDetectorRef, ViewChild, ElementRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import * as L from 'leaflet';
import { CreditoService } from '../../../../core/services/credito.service';
import { ClienteService } from '../../../../core/services/cliente.service';
import { Credito } from '../../../../core/models/credito.model';
import { environment } from '../../../../../environments/environment';

export interface ClienteMapa {
  clienteId: number;
  nombre: string;
  documento: string;
  celular?: string;
  domicilio: string;
  referencia?: string;
  latitud?: number;
  longitud?: number;
  direccionGps?: string;
  ubicacionCapturadaPor?: string;
  fechaUbicacionGps?: string;
  fotosUbicacion: string[];
  estadoPeor: 'MORA' | 'ATRASADO' | 'ACTIVO';
  diasAtrasoMax: number;
  deudaTotal: number;
  creditosIds: number[];
  principalCreditoId: number;
  simboloMoneda: string;
}

@Component({
  selector: 'app-admin-mapa-cobranza',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule],
  templateUrl: './admin-mapa-cobranza.component.html',
  styleUrl: './admin-mapa-cobranza.component.css'
})
export class AdminMapaCobranzaComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('mapContainer') mapContainer!: ElementRef<HTMLDivElement>;
  @ViewChild('captureMapContainer') captureMapContainer?: ElementRef<HTMLDivElement>;

  private creditoService = inject(CreditoService);
  private clienteService = inject(ClienteService);
  private router = inject(Router);
  private cdr = inject(ChangeDetectorRef);

  clientes: ClienteMapa[] = [];
  cargando = true;
  error = '';
  searchTerm = '';
  filtro: 'todos' | 'atraso' | 'con_gps' | 'sin_gps' = 'todos';

  // Mapa principal
  private map: L.Map | null = null;
  private markersLayer: L.LayerGroup | null = null;
  private markerByClienteId = new Map<number, L.Marker>();
  private readonly DEFAULT_CENTER: [number, number] = [-6.0342, -76.9717]; // Moyobamba, San Martín

  // Modal de captura GPS
  showGpsModal = false;
  clienteEditando: ClienteMapa | null = null;
  gpsLat: number | null = null;
  gpsLng: number | null = null;
  gpsPrecision: number | null = null;
  gpsDireccion = '';
  gpsReferencia = '';
  obteniendoGps = false;
  guardandoGps = false;
  gpsError = '';
  fotosExistentes: string[] = [];
  fotosNuevas: { file: File; previewUrl: string }[] = [];
  fotosHuboCambios = false;
  readonly MAX_FOTOS = 5;
  private captureMap: L.Map | null = null;
  private captureMarker: L.Marker | null = null;
  private captureCircle: L.Circle | null = null;

  ngOnInit(): void {
    this.cargarDatos();
  }

  ngAfterViewInit(): void {
    this.initMainMap();
  }

  ngOnDestroy(): void {
    this.destroyCaptureMap();
    if (this.map) {
      this.map.remove();
      this.map = null;
    }
  }

  get totalConGps(): number {
    return this.clientes.filter(c => this.tieneGps(c)).length;
  }

  get totalSinGps(): number {
    return this.clientes.filter(c => !this.tieneGps(c)).length;
  }

  get totalEnMoraOAtraso(): number {
    return this.clientes.filter(c => c.estadoPeor === 'MORA' || c.estadoPeor === 'ATRASADO').length;
  }

  get clientesFiltrados(): ClienteMapa[] {
    let list = this.clientes;

    if (this.filtro === 'atraso') {
      list = list.filter(c => c.estadoPeor === 'MORA' || c.estadoPeor === 'ATRASADO');
    } else if (this.filtro === 'con_gps') {
      list = list.filter(c => this.tieneGps(c));
    } else if (this.filtro === 'sin_gps') {
      list = list.filter(c => !this.tieneGps(c));
    }

    const q = this.searchTerm.trim().toLowerCase();
    if (q) {
      list = list.filter(c =>
        c.nombre.toLowerCase().includes(q) ||
        c.documento.toLowerCase().includes(q) ||
        (c.domicilio || '').toLowerCase().includes(q) ||
        (c.direccionGps || '').toLowerCase().includes(q)
      );
    }

    return list;
  }

  tieneGps(c: ClienteMapa): boolean {
    return typeof c.latitud === 'number' && typeof c.longitud === 'number' && !isNaN(c.latitud) && !isNaN(c.longitud);
  }

  cargarDatos(): void {
    this.cargando = true;
    this.error = '';
    this.creditoService.obtenerCarteraGeneral().subscribe({
      next: (creditos) => {
        this.clientes = this.agruparClientes(creditos);
        this.cargando = false;
        this.cdr.detectChanges();
        this.renderMarkers();
      },
      error: (err) => {
        console.error(err);
        this.error = 'No se pudo cargar la cartera de clientes para el mapa.';
        this.cargando = false;
        this.cdr.detectChanges();
      }
    });
  }

  private agruparClientes(creditos: Credito[]): ClienteMapa[] {
    const map = new Map<number, ClienteMapa>();
    const vigentes = creditos.filter(c =>
      c.estado === 'ACTIVO' || c.estado === 'ATRASADO' || c.estado === 'MORA'
    );

    const rank: Record<'ACTIVO' | 'ATRASADO' | 'MORA', number> = {
      ACTIVO: 1,
      ATRASADO: 2,
      MORA: 3
    };

    for (const c of vigentes) {
      const cli: any = c.cliente;
      const clienteId = cli?.id;
      if (!clienteId) continue;

      const estadoCredito: 'ACTIVO' | 'ATRASADO' | 'MORA' =
        c.estado === 'MORA' || (c.diasAtraso || 0) > 3
          ? 'MORA'
          : c.estado === 'ATRASADO' || (c.diasAtraso || 0) > 0
            ? 'ATRASADO'
            : 'ACTIVO';

      const existing = map.get(clienteId);
      if (!existing) {
        map.set(clienteId, {
          clienteId,
          nombre: c.nombreCliente || cli?.nombre || 'Cliente',
          documento: c.documento || `${cli?.tipoDocumento || 'DNI'} - ${cli?.numeroDocumento || ''}`,
          celular: cli?.celular || cli?.telefono || '',
          domicilio: cli?.domicilio || cli?.direccion || '',
          referencia: cli?.referencia || '',
          latitud: cli?.latitud ?? undefined,
          longitud: cli?.longitud ?? undefined,
          direccionGps: cli?.direccionGps || '',
          ubicacionCapturadaPor: cli?.ubicacionCapturadaPor || '',
          fechaUbicacionGps: cli?.fechaUbicacionGps || '',
          fotosUbicacion: this.parseFotosUbicacion(cli?.fotosUbicacion),
          estadoPeor: estadoCredito,
          diasAtrasoMax: c.diasAtraso || 0,
          deudaTotal: c.debeActualidad || 0,
          creditosIds: [c.id],
          principalCreditoId: c.id,
          simboloMoneda: c.simboloMoneda || 'S/'
        });
      } else {
        existing.deudaTotal += c.debeActualidad || 0;
        existing.creditosIds.push(c.id);
        if ((c.diasAtraso || 0) > existing.diasAtrasoMax) {
          existing.diasAtrasoMax = c.diasAtraso || 0;
        }
        if (rank[estadoCredito] > rank[existing.estadoPeor]) {
          existing.estadoPeor = estadoCredito;
          existing.principalCreditoId = c.id;
        }
      }
    }

    return Array.from(map.values()).sort((a, b) => rank[b.estadoPeor] - rank[a.estadoPeor] || b.diasAtrasoMax - a.diasAtrasoMax);
  }

  private initMainMap(): void {
    if (this.map || !this.mapContainer) return;

    this.map = L.map(this.mapContainer.nativeElement, {
      center: this.DEFAULT_CENTER,
      zoom: 14,
      zoomControl: true
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19
    }).addTo(this.map);

    this.markersLayer = L.layerGroup().addTo(this.map);
    this.renderMarkers();
  }

  onFiltroChange(nuevo: 'todos' | 'atraso' | 'con_gps' | 'sin_gps'): void {
    this.filtro = nuevo;
    this.renderMarkers();
  }

  onSearchChange(): void {
    this.renderMarkers();
  }

  private renderMarkers(): void {
    if (!this.map || !this.markersLayer) return;

    this.markersLayer.clearLayers();
    this.markerByClienteId.clear();

    const conGps = this.clientesFiltrados.filter(c => this.tieneGps(c));
    const bounds: L.LatLngExpression[] = [];

    for (const c of conGps) {
      const lat = c.latitud!;
      const lng = c.longitud!;
      bounds.push([lat, lng]);

      const color =
        c.estadoPeor === 'MORA' ? '#dc2626' :
        c.estadoPeor === 'ATRASADO' ? '#f59e0b' : '#16a34a';

      const icon = L.divIcon({
        className: 'custom-pin-wrapper',
        html: `
          <div style="position:relative;display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
            <div style="background:${color};color:#fff;padding:3px 7px;border-radius:999px;font-size:10px;font-weight:800;white-space:nowrap;box-shadow:0 3px 10px rgba(0,0,0,0.35);border:2px solid #fff;">
              ${this.escapeHtml(c.nombre.split(' ')[0])} · ${c.simboloMoneda} ${c.deudaTotal.toFixed(0)}
            </div>
            <div style="width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-top:8px solid ${color};margin-top:-1px;"></div>
          </div>
        `,
        iconSize: [0, 0],
        iconAnchor: [0, 0]
      });

      const marker = L.marker([lat, lng], { icon });
      marker.bindPopup(this.buildPopupElement(c), { maxWidth: 290 });
      marker.addTo(this.markersLayer);
      this.markerByClienteId.set(c.clienteId, marker);
    }

    if (bounds.length > 0) {
      this.map.fitBounds(L.latLngBounds(bounds), { padding: [40, 40], maxZoom: 16 });
    }
  }

  private buildPopupElement(c: ClienteMapa): HTMLElement {
    const div = document.createElement('div');
    div.className = 'text-xs space-y-2 min-w-[230px]';

    const badgeColor =
      c.estadoPeor === 'MORA' ? '#dc2626' :
      c.estadoPeor === 'ATRASADO' ? '#d97706' : '#16a34a';

    const cleanPhone = (c.celular || '').replace(/\D/g, '');
    const waLink = cleanPhone ? `https://wa.me/51${cleanPhone}` : '';
    const mapsLink = `https://www.google.com/maps/dir/?api=1&destination=${c.latitud},${c.longitud}`;
    const fotosHtml = c.fotosUbicacion.length > 0
      ? `<div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:6px;">
          ${c.fotosUbicacion.map(f => {
            const url = this.escapeHtml(this.getArchivoUrl(f));
            return `<a href="${url}" target="_blank" rel="noopener" title="Ver foto del domicilio"><img src="${url}" style="width:44px;height:44px;object-fit:cover;border-radius:6px;border:1px solid #cbd5e1;" /></a>`;
          }).join('')}
        </div>`
      : '';

    div.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
        <div>
          <div style="font-weight:800;font-size:13px;color:#0f172a;">${this.escapeHtml(c.nombre)}</div>
          <div style="color:#64748b;font-size:11px;">${this.escapeHtml(c.documento)}</div>
        </div>
        <span style="background:${badgeColor};color:#fff;padding:2px 7px;border-radius:999px;font-size:10px;font-weight:700;">
          ${c.estadoPeor}${c.diasAtrasoMax > 0 ? ` (${c.diasAtrasoMax}d)` : ''}
        </span>
      </div>
      <div style="background:#f8fafc;border-radius:8px;padding:6px 8px;border:1px solid #e2e8f0;">
        <div style="font-weight:700;color:#0f172a;">Deuda: ${this.escapeHtml(c.simboloMoneda)} ${c.deudaTotal.toFixed(2)}</div>
        ${c.direccionGps ? `<div style="margin-top:3px;color:#0f766e;font-weight:600;">📍 ${this.escapeHtml(c.direccionGps)}</div>` : ''}
        ${c.domicilio ? `<div style="margin-top:2px;color:#475569;">🏠 ${this.escapeHtml(c.domicilio)}</div>` : ''}
        ${c.referencia ? `<div style="margin-top:2px;color:#64748b;">Ref: ${this.escapeHtml(c.referencia)}</div>` : ''}
        ${fotosHtml}
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;padding-top:2px;">
        <a href="${mapsLink}" target="_blank" rel="noopener"
           style="flex:1;text-align:center;background:#2563eb;color:#fff;padding:5px 8px;border-radius:8px;font-weight:700;text-decoration:none;">
          Cómo llegar
        </a>
        ${waLink ? `<a href="${waLink}" target="_blank" rel="noopener" style="background:#16a34a;color:#fff;padding:5px 8px;border-radius:8px;font-weight:700;text-decoration:none;">WhatsApp</a>` : ''}
        <button data-action="credito" style="background:#0f172a;color:#fff;padding:5px 8px;border-radius:8px;font-weight:700;border:none;cursor:pointer;">Ver Crédito</button>
        <button data-action="gps" style="background:#e2e8f0;color:#0f172a;padding:5px 8px;border-radius:8px;font-weight:700;border:none;cursor:pointer;">Actualizar GPS</button>
      </div>
    `;

    div.querySelector('[data-action="credito"]')?.addEventListener('click', () => {
      this.router.navigate(['/dashboard/admin/cartera', c.principalCreditoId]);
    });
    div.querySelector('[data-action="gps"]')?.addEventListener('click', () => {
      this.abrirCapturaGps(c);
    });

    return div;
  }

  enfocarCliente(c: ClienteMapa): void {
    if (!this.tieneGps(c) || !this.map) {
      this.abrirCapturaGps(c);
      return;
    }
    this.map.setView([c.latitud!, c.longitud!], 17, { animate: true });
    const marker = this.markerByClienteId.get(c.clienteId);
    marker?.openPopup();
  }

  abrirCapturaGps(c: ClienteMapa): void {
    this.clienteEditando = c;
    this.gpsLat = c.latitud ?? null;
    this.gpsLng = c.longitud ?? null;
    this.gpsPrecision = null;
    this.gpsDireccion = c.direccionGps || c.domicilio || '';
    this.gpsReferencia = c.referencia || '';
    this.gpsError = '';
    this.limpiarFotosNuevas();
    this.fotosExistentes = [...(c.fotosUbicacion || [])];
    this.fotosHuboCambios = false;
    this.showGpsModal = true;
    this.cdr.detectChanges();

    setTimeout(() => {
      this.initCaptureMap();
      if (this.gpsLat === null || this.gpsLng === null) {
        this.capturarMiGps();
      }
    }, 80);
  }

  cerrarGpsModal(): void {
    this.showGpsModal = false;
    this.clienteEditando = null;
    this.limpiarFotosNuevas();
    this.fotosExistentes = [];
    this.fotosHuboCambios = false;
    this.destroyCaptureMap();
  }

  private destroyCaptureMap(): void {
    if (this.captureMap) {
      this.captureMap.remove();
      this.captureMap = null;
      this.captureMarker = null;
      this.captureCircle = null;
    }
  }

  private initCaptureMap(): void {
    if (!this.captureMapContainer) return;
    this.destroyCaptureMap();

    const startLat = this.gpsLat ?? this.DEFAULT_CENTER[0];
    const startLng = this.gpsLng ?? this.DEFAULT_CENTER[1];

    this.captureMap = L.map(this.captureMapContainer.nativeElement, {
      center: [startLat, startLng],
      zoom: this.gpsLat !== null ? 17 : 14
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19
    }).addTo(this.captureMap);

    const pinIcon = L.divIcon({
      className: 'capture-pin',
      html: `<div style="width:22px;height:22px;border-radius:50%;background:#dc2626;border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,0.4);transform:translate(-50%,-50%);"></div>`,
      iconSize: [0, 0]
    });

    this.captureMarker = L.marker([startLat, startLng], { icon: pinIcon, draggable: true }).addTo(this.captureMap);
    this.captureMarker.on('dragend', () => {
      const pos = this.captureMarker!.getLatLng();
      this.gpsLat = Number(pos.lat.toFixed(7));
      this.gpsLng = Number(pos.lng.toFixed(7));
      this.cdr.detectChanges();
    });

    this.captureMap.on('click', (e: L.LeafletMouseEvent) => {
      this.setCapturePoint(e.latlng.lat, e.latlng.lng);
    });
  }

  private setCapturePoint(lat: number, lng: number, accuracy?: number): void {
    this.gpsLat = Number(lat.toFixed(7));
    this.gpsLng = Number(lng.toFixed(7));
    if (accuracy !== undefined) {
      this.gpsPrecision = Math.round(accuracy);
    }

    if (this.captureMap && this.captureMarker) {
      this.captureMarker.setLatLng([this.gpsLat, this.gpsLng]);
      this.captureMap.setView([this.gpsLat, this.gpsLng], 17);

      if (this.captureCircle) {
        this.captureCircle.remove();
        this.captureCircle = null;
      }
      if (this.gpsPrecision) {
        this.captureCircle = L.circle([this.gpsLat, this.gpsLng], {
          radius: this.gpsPrecision,
          color: '#2563eb',
          fillColor: '#3b82f6',
          fillOpacity: 0.15,
          weight: 1
        }).addTo(this.captureMap);
      }
    }
    this.cdr.detectChanges();
  }

  capturarMiGps(): void {
    if (!navigator.geolocation) {
      this.gpsError = 'Tu navegador o dispositivo no soporta geolocalización GPS.';
      return;
    }

    this.obteniendoGps = true;
    this.gpsError = '';

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        this.obteniendoGps = false;
        this.setCapturePoint(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy);
        this.autocompletarDireccion(pos.coords.latitude, pos.coords.longitude);
      },
      (err) => {
        this.obteniendoGps = false;
        this.gpsError =
          err.code === err.PERMISSION_DENIED
            ? 'Permiso de ubicación denegado. Activa el GPS en tu navegador/celular.'
            : 'No se pudo obtener la ubicación GPS. Puedes tocar el mapa para fijar el punto manualmente.';
        this.cdr.detectChanges();
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  }

  private async autocompletarDireccion(lat: number, lng: number): Promise<void> {
    try {
      const resp = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&accept-language=es`
      );
      if (!resp.ok) return;
      const data = await resp.json();
      const addr = data?.address || {};
      const partes = [
        addr.road ? `${addr.road}${addr.house_number ? ' ' + addr.house_number : ''}` : '',
        addr.suburb || addr.neighbourhood || addr.village || '',
        addr.city || addr.town || addr.county || ''
      ].filter(Boolean);

      if (partes.length > 0 && (!this.gpsDireccion || this.gpsDireccion === this.clienteEditando?.domicilio)) {
        this.gpsDireccion = partes.join(', ');
        this.cdr.detectChanges();
      }
    } catch {
      // Silencioso: el trabajador siempre puede escribir o editar la dirección manualmente
    }
  }

  guardarUbicacionGps(): void {
    if (!this.clienteEditando || this.gpsLat === null || this.gpsLng === null || this.guardandoGps) return;

    this.guardandoGps = true;
    this.gpsError = '';
    const clienteId = this.clienteEditando.clienteId;
    const latGuardada = this.gpsLat;
    const lngGuardada = this.gpsLng;
    const dirGuardada = this.gpsDireccion;
    const refGuardada = this.gpsReferencia;

    this.clienteService.actualizarUbicacion(clienteId, {
      latitud: latGuardada,
      longitud: lngGuardada,
      direccionGps: dirGuardada,
      referencia: refGuardada
    }).subscribe({
      next: () => {
        const target = this.clientes.find(x => x.clienteId === clienteId);
        if (target) {
          target.latitud = latGuardada;
          target.longitud = lngGuardada;
          target.direccionGps = dirGuardada;
          if (refGuardada.trim()) target.referencia = refGuardada.trim();
        }

        if (this.fotosNuevas.length > 0 || this.fotosHuboCambios) {
          const archivos = this.fotosNuevas.map(f => f.file);
          this.clienteService.subirFotosUbicacion(clienteId, archivos, this.fotosExistentes).subscribe({
            next: (res) => {
              if (target) {
                target.fotosUbicacion = res.fotos || [];
              }
              this.finalizarGuardadoGps();
            },
            error: (err) => {
              this.guardandoGps = false;
              this.gpsError = err.error?.error || err.error?.message || 'Se guardó el GPS, pero hubo un error al subir las fotos.';
              this.cdr.detectChanges();
            }
          });
          return;
        }

        this.finalizarGuardadoGps();
      },
      error: (err) => {
        this.guardandoGps = false;
        this.gpsError = err.error?.error || err.error?.message || 'Error al guardar la ubicación GPS.';
        this.cdr.detectChanges();
      }
    });
  }

  private finalizarGuardadoGps(): void {
    this.guardandoGps = false;
    this.cerrarGpsModal();
    this.renderMarkers();
    this.cdr.detectChanges();
  }

  get totalFotosModal(): number {
    return this.fotosExistentes.length + this.fotosNuevas.length;
  }

  onFotosSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;

    this.gpsError = '';
    const disponibles = this.MAX_FOTOS - this.totalFotosModal;
    if (disponibles <= 0) {
      this.gpsError = `Solo se permiten máximo ${this.MAX_FOTOS} fotos por domicilio.`;
      input.value = '';
      return;
    }

    const seleccionados = Array.from(input.files);
    if (seleccionados.length > disponibles) {
      this.gpsError = `Solo puedes agregar ${disponibles} foto(s) más (máximo ${this.MAX_FOTOS} en total).`;
    }

    for (const file of seleccionados.slice(0, disponibles)) {
      if (!file.type.startsWith('image/')) {
        this.gpsError = 'Solo se permiten archivos de imagen (JPG, PNG, WEBP).';
        continue;
      }
      this.fotosNuevas.push({
        file,
        previewUrl: URL.createObjectURL(file)
      });
    }

    input.value = '';
    this.cdr.detectChanges();
  }

  eliminarFotoExistente(index: number): void {
    this.fotosExistentes.splice(index, 1);
    this.fotosHuboCambios = true;
    this.cdr.detectChanges();
  }

  eliminarFotoNueva(index: number): void {
    const removed = this.fotosNuevas.splice(index, 1)[0];
    if (removed) {
      URL.revokeObjectURL(removed.previewUrl);
    }
    this.cdr.detectChanges();
  }

  private limpiarFotosNuevas(): void {
    for (const item of this.fotosNuevas) {
      URL.revokeObjectURL(item.previewUrl);
    }
    this.fotosNuevas = [];
  }

  getArchivoUrl(path: string): string {
    if (!path) return '';
    if (path.startsWith('http://') || path.startsWith('https://')) return path;
    const base = environment.apiUrl.replace(/\/$/, '');
    const normalized = path.startsWith('/') ? path : `/${path}`;
    return `${base}/archivos${normalized}`;
  }

  private parseFotosUbicacion(raw?: string): string[] {
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  }

  private escapeHtml(text: string): string {
    return (text || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}
