// src/app/features/dashboard/pages/admin-crear-credito/admin-crear-credito.component.ts
import { Component, OnInit, OnDestroy, ChangeDetectorRef, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { CreditoService } from '../../../../core/services/credito.service';
import { ClienteService } from '../../../../core/services/cliente.service';
import { AuthService } from '../../../../core/services/auth.service';
import { NotificationService } from '../../../../core/services/notification.service';
import { FinancieroHelper, CuotaSimulada } from '../../../../core/utils/financiero.helper';
import { CronogramaSimulacionPdfService } from '../../../../core/services/cronograma-simulacion-pdf.service';
import { environment } from '../../../../../environments/environment';

@Component({
  selector: 'app-admin-crear-credito',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterModule, LucideAngularModule],
  templateUrl: './admin-crear-credito.component.html',
  styles: [`
    input[type="text"] { text-transform: uppercase; }
  `]
})
export class AdminCrearCreditoComponent implements OnInit, OnDestroy {
  private notificationService = inject(NotificationService);
  private simulacionPdfService = inject(CronogramaSimulacionPdfService);
  formulario!: FormGroup;
  cargando = false;
  tiposCredito: any[] = [];
  monedas: any[] = [];
  
  // Variables para la simulación del cronograma
  tasaSimulada: number = 0;
  cuotasSimuladas: CuotaSimulada[] = [];
  montoTotalSimulado: number = 0;
  interesTotalSimulado: number = 0;
  generandoImagen = false;
  
  exito = false;
  mensajeExito = '';
  
  errorToast = false;
  mensajeErrorToast = '';

  clienteAdvertencia = '';
  clienteAdvertenciaTipo: 'warning' | 'error' = 'warning';

  // Fotos opcionales del domicilio (máx. 5)
  fotosDomicilioExistentes: string[] = [];
  fotosDomicilioNuevas: { file: File; previewUrl: string }[] = [];
  fotosDomicilioHuboCambios = false;
  readonly MAX_FOTOS_DOMICILIO = 5;
  
  private get DRAFT_KEY(): string {
    const user = this.authService.currentUserData();
    return `draft_admin_crear_credito_${user?.sub || 'default'}`;
  }

  constructor(
    private fb: FormBuilder,
    private creditoService: CreditoService,
    private clienteService: ClienteService,
    private authService: AuthService,
    private router: Router,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit() {
    this.initForm();
    this.cargarCatalogos();
    this.cargarBorrador();
    
    // Autoguardado al cambiar valores
    this.formulario.valueChanges.subscribe(val => {
      this.guardarBorrador(val);
    });
  }

  private guardarBorrador(data: any) {
    try {
      localStorage.setItem(this.DRAFT_KEY, JSON.stringify(data));
    } catch (e) {
      console.warn('Error guardando borrador', e);
    }
  }

  private cargarBorrador() {
    try {
      const draft = localStorage.getItem(this.DRAFT_KEY);
      if (draft) {
        const parsedDraft = JSON.parse(draft);
        parsedDraft.monedaId = 4; // Forzar siempre el ID 4 de la moneda Sol
        this.formulario.patchValue(parsedDraft, { emitEvent: false });
      }
    } catch (e) {
      console.warn('Error leyendo borrador', e);
    }
  }

  limpiarFormulario() {
    if (confirm('¿Estás seguro de vaciar el formulario? Se perderán los datos ingresados.')) {
      this.formulario.reset({
        tipoPersona: 'NATURAL',
        tipoDocumento: 'DNI',
        plazoMeses: 12,
        monedaId: 4,
        periodoGracia: 0,
        numeroDependientes: 0,
        situacionLaboral: 'DEPENDIENTE',
        canalEstadoCuenta: 'EMAIL',
        desembolsarAutomaticamente: false,
        fechaDesembolso: '',
        exentoMoraAutomatica: false,
        aplicarDescuentoTasa: false,
        tasaPersonalizada: null,
        motivoDescuentoTasa: ''
      });
      localStorage.removeItem(this.DRAFT_KEY);
      this.fotosDomicilioExistentes = [];
      this.limpiarFotosDomicilioNuevas();
      this.fotosDomicilioHuboCambios = false;
    }
  }

  initForm() {
    this.formulario = this.fb.group({
      // 1. Datos Personales
      tipoPersona: ['NATURAL', Validators.required],
      tipoDocumento: ['DNI', Validators.required],
      numeroDocumento: ['', [Validators.required, Validators.minLength(8), Validators.pattern('^[0-9]+$')]],
      nombres: ['', Validators.required],
      apellidoPaterno: ['', Validators.required],
      apellidoMaterno: [''],
      email: [''],
      fechaNacimiento: [''],
      sexo: ['MASCULINO'],
      celular: ['', [Validators.pattern('^[0-9]+$')]],
      telefono: [''],
      nacionalidad: ['PERUANA'],
      estadoCivil: ['SOLTERO'],
      gradoInstruccion: ['SECUNDARIA'],
      numeroDependientes: [0],
      contactoFamiliarNombre: [''],
      contactoFamiliarCelular: [''],

      // Condicional Jurídica
      razonSocialJuridica: [''],
      rucJuridico: [''],
      representanteLegal: [''],

      // 2. Ubicación
      departamento: [''],
      provincia: [''],
      distrito: [''],
      direccion: [''],
      urbanizacion: [''],
      manzana: [''],
      lote: [''],
      codigoPostal: [''],
      referencia: [''],

      // 3. Laboral
      situacionLaboral: ['DEPENDIENTE'],
      empresa: [''],
      cargoOcupacion: [''],
      ingresoMensual: [null],
      ingresoBrutoMensual: [null],
      fechaIngresoLaboral: [''],
      rucPropio: [''],
      rucEmpresa: [''],
      direccionEmpresa: [''],

      // 4. Cónyuge y Garante
      nombresConyuge: [''],
      apellidoPaConyuge: [''],
      apellidoMatConyuge: [''],
      conyugeTipoDocumento: ['DNI'],
      conyugeNumeroDocumento: [''],
      conyugeOcupacion: [''],
      
      garanteNombre: [''],
      garanteDni: [''],
      garanteTelefono: [''],

      // 5. Crédito
      montoSolicitado: [null, [Validators.required, Validators.min(100)]],
      plazoMeses: [12, [Validators.required, Validators.min(1)]],
      tipoCreditoId: ['', Validators.required],
      monedaId: [4, Validators.required], // ID 4 = Soles en BD
      periodoGracia: [0],
      bancoDesembolso: [''],
      cuentaDesembolso: ['', [Validators.pattern('^[0-9]+$')]],
      canalEstadoCuenta: ['EMAIL'],
      desembolsarAutomaticamente: [false],
      descuentoRetencion: [0],
      fechaDesembolso: [''],
      exentoMoraAutomatica: [false],
      
      // Descuento de Tasa
      aplicarDescuentoTasa: [false],
      tasaPersonalizada: [null],
      motivoDescuentoTasa: ['']
    });

    // Subscripción para validaciones dinámicas del descuento
    this.formulario.get('aplicarDescuentoTasa')?.valueChanges.subscribe(activado => {
      const tasaCtrl = this.formulario.get('tasaPersonalizada');
      const motivoCtrl = this.formulario.get('motivoDescuentoTasa');
      
      if (activado) {
        tasaCtrl?.setValidators([Validators.required, Validators.min(0.01)]);
        motivoCtrl?.setValidators([Validators.required]);
      } else {
        tasaCtrl?.clearValidators();
        motivoCtrl?.clearValidators();
        tasaCtrl?.setValue(null, { emitEvent: false });
        motivoCtrl?.setValue('', { emitEvent: false });
      }
      tasaCtrl?.updateValueAndValidity();
      motivoCtrl?.updateValueAndValidity();
    });
  }

  buscarCliente() {
    const documento = this.formulario.get('numeroDocumento')?.value;
    if (!documento || documento.length < 8) {
      this.mostrarError('Ingrese un número de documento válido para buscar.');
      return;
    }

    this.cargando = true;
    this.clienteAdvertencia = '';
    this.clienteService.buscarPorDocumento(documento).subscribe({
      next: (cliente) => {
        this.cargando = false;
        this.cdr.detectChanges();
        if (cliente) {
          // Parsear datosSolicitud si existe para obtener nombres, apellidos y sexo
          let nombres = cliente.usuario?.nombreCompleto?.split(' ')[0] || '';
          let apellidoPaterno = '';
          let apellidoMaterno = '';
          let sexoExtra = '';

          if (cliente.datosSolicitud) {
            try {
              const extra = JSON.parse(cliente.datosSolicitud);
              if (extra.nombres) nombres = extra.nombres;
              if (extra.apellidoPaterno) apellidoPaterno = extra.apellidoPaterno;
              if (extra.apellidoMaterno) apellidoMaterno = extra.apellidoMaterno;
              if (extra.sexo) sexoExtra = extra.sexo;
            } catch (e) {
              console.error('Error parseando datosSolicitud:', e);
            }
          }

          // Autocompletar datos del cliente
          this.formulario.patchValue({
            tipoPersona: cliente.tipoPersona || 'NATURAL',
            tipoDocumento: cliente.tipoDocumento || 'DNI',
            nombres: nombres,
            apellidoPaterno: apellidoPaterno,
            apellidoMaterno: apellidoMaterno,
            sexo: cliente.sexo || sexoExtra || 'MASCULINO',
            email: cliente.usuario?.email || '',
            fechaNacimiento: cliente.fechaNacimiento || '',
            celular: cliente.celular || cliente.telefono || '',
            telefono: cliente.telefono || '',
            estadoCivil: cliente.estadoCivil || 'SOLTERO',
            contactoFamiliarNombre: cliente.contactoFamiliarNombre || '',
            contactoFamiliarCelular: cliente.contactoFamiliarCelular || '',
            situacionLaboral: cliente.situacionLaboral || 'DEPENDIENTE',
            empresa: cliente.empresa || '',
            cargoOcupacion: cliente.cargoOcupacion || '',
            ingresoMensual: cliente.ingresoMensual || null,
            rucEmpresa: cliente.rucEmpresa || '',
            telefonoEmpresa: cliente.telefonoEmpresa || '',
            direccionEmpresa: cliente.direccionEmpresa || '',
            departamento: '',
          });
          
          this.mostrarExitoTemporal('Cliente recurrente encontrado. Datos autocompletados.');
          this.fotosDomicilioExistentes = this.parseFotosUbicacion(cliente.fotosUbicacion);
          this.fotosDomicilioHuboCambios = false;

          // Verificar si tiene créditos activos o atrasados
          if (cliente.estado === 'MOROSO') {
            this.clienteAdvertencia = 'Este cliente tiene calificación de MOROSO en el sistema base.';
            this.clienteAdvertenciaTipo = 'error';
          }

          this.creditoService.obtenerCarteraGeneral().subscribe({
            next: (cartera) => {
              const creditosActivos = cartera.filter(c => c.cliente?.numeroDocumento === documento && c.estado !== 'PAGADO' && c.estado !== 'RECHAZADO' && c.estado !== 'RESUELTO' && c.estado !== 'REFINANCIADO');
              
              if (creditosActivos.length > 0) {
                const conAtraso = creditosActivos.some(c => (c.diasAtraso ?? 0) > 0 || c.estado === 'ATRASADO' || c.estado === 'MORA');
                
                if (conAtraso || cliente.estado === 'MOROSO') {
                  this.clienteAdvertencia = `¡CUIDADO! Este cliente ya tiene ${creditosActivos.length} crédito(s) activo(s) y presenta DÍAS DE ATRASO en sus pagos.`;
                  this.clienteAdvertenciaTipo = 'error';
                } else if (!this.clienteAdvertencia) {
                  this.clienteAdvertencia = `Aviso: Este cliente ya tiene ${creditosActivos.length} crédito(s) activo(s). Verifique si tiene capacidad para uno nuevo.`;
                  this.clienteAdvertenciaTipo = 'warning';
                }
              }
              this.cdr.detectChanges();
            }
          });
        }
      },
      error: (err) => {
        this.cargando = false;
        this.cdr.detectChanges();
        if (err.status === 404) {
          this.mostrarError('Cliente no encontrado. Es un cliente nuevo.');
        } else {
          this.mostrarError('Error al buscar el cliente.');
        }
      }
    });
  }

  soloNumeros(event: any, controlName: string) {
    const inputValue = event.target.value;
    const numericValue = inputValue.replace(/[^0-9]/g, '');
    if (inputValue !== numericValue) {
      this.formulario.get(controlName)?.setValue(numericValue, { emitEvent: false });
    }
  }

  cargarCatalogos() {
    this.creditoService.obtenerTiposCreditoActivos().subscribe({
      next: (res) => {
        this.tiposCredito = res;
        this.cdr.detectChanges();
      },
      error: (err) => console.error('Error cargando tipos', err)
    });
    this.creditoService.obtenerMonedasActivas().subscribe({
      next: (res) => {
        this.monedas = res;
        // Se omite la asignación automática para respetar el ID 4 fijo en BD
        this.cdr.detectChanges();
      },
      error: (err) => console.error('Error cargando monedas', err)
    });
  }

  abrirModalCronograma() {
    const vals = this.formulario.value;
    if (!vals.montoSolicitado || !vals.plazoMeses || !vals.tipoCreditoId) {
      alert('Debe ingresar el monto, el plazo y seleccionar el tipo de crédito primero.');
      return;
    }

    const tipoId = parseInt(vals.tipoCreditoId, 10);
    const tipo = this.tiposCredito.find(t => t.id === tipoId);
    
    // Asignar tasa simulada (si no hay tipo, se usa 0)
    // Buscaremos la tasa que aplique al monto, o usaremos la tasa base.
    this.tasaSimulada = 0;
    if (tipo) {
      if (tipo.rangos && tipo.rangos.length > 0) {
        const rango = tipo.rangos.find((r: any) => vals.montoSolicitado >= r.montoMinimo && vals.montoSolicitado <= r.montoMaximo);
        this.tasaSimulada = rango ? rango.tasaMensual : tipo.rangos[0].tasaMensual;
      } else {
        // En caso de que haya una tasa global en el tipo
        this.tasaSimulada = tipo.tasaMensual || 0;
      }
    }
    
    // Si el usuario activó el descuento de tasa, usar esa en su lugar
    if (vals.aplicarDescuentoTasa && vals.tasaPersonalizada) {
      this.tasaSimulada = parseFloat(vals.tasaPersonalizada);
    }

    this.cuotasSimuladas = FinancieroHelper.calcularAmortizacionFrancesa(
      vals.montoSolicitado,
      vals.plazoMeses,
      this.tasaSimulada,
      vals.periodoGracia || 0,
      vals.fechaDesembolso ? new Date(vals.fechaDesembolso + 'T00:00:00') : undefined
    );

    this.montoTotalSimulado = this.cuotasSimuladas.reduce((acc, c) => acc + c.total, 0);
    this.interesTotalSimulado = this.cuotasSimuladas.reduce((acc, c) => acc + c.interes, 0);

    const modal = document.getElementById('modal_cronograma') as HTMLDialogElement;
    if (modal) {
      modal.showModal();
    }
  }

  cerrarModal() {
    const modal = document.getElementById('modal_cronograma') as HTMLDialogElement;
    if (modal) {
      modal.close();
    }
  }

  private async generarPdfSimulacion(): Promise<Blob | null> {
    if (!this.cuotasSimuladas || this.cuotasSimuladas.length === 0) return null;

    this.generandoImagen = true;
    this.cdr.detectChanges();

    try {
      const vals = this.formulario.value;
      const tipoId = parseInt(vals.tipoCreditoId, 10);
      const tipo = this.tiposCredito.find(t => t.id === tipoId);
      const monedaId = parseInt(vals.monedaId, 10);
      const moneda = this.monedas.find(m => m.id === monedaId);

      let clienteNombre = '';
      if (vals.tipoPersona === 'JURIDICA') {
        clienteNombre = vals.razonSocial || '';
      } else {
        clienteNombre = `${vals.nombres || ''} ${vals.apellidoPaterno || ''} ${vals.apellidoMaterno || ''}`.replace(/\s+/g, ' ').trim();
      }

      return await this.simulacionPdfService.generarPdfBlob({
        clienteNombre: clienteNombre || 'Cliente / Simulación',
        tipoDocumento: vals.tipoDocumento,
        numeroDocumento: vals.numeroDocumento,
        tipoCreditoNombre: tipo?.nombre || 'Crédito',
        monedaSimbolo: moneda?.simbolo || 'S/',
        montoSolicitado: Number(vals.montoSolicitado) || 0,
        plazoMeses: Number(vals.plazoMeses) || 0,
        periodoGracia: Number(vals.periodoGracia) || 0,
        tasaMensual: this.tasaSimulada,
        fechaDesembolso: vals.fechaDesembolso || new Date(),
        montoTotalPagar: this.montoTotalSimulado,
        interesTotal: this.interesTotalSimulado,
        cuotas: this.cuotasSimuladas
      });
    } catch (error) {
      console.error('Error al generar el PDF del cronograma', error);
      return null;
    } finally {
      this.generandoImagen = false;
      this.cdr.detectChanges();
    }
  }

  async descargarImagen() {
    const blob = await this.generarPdfSimulacion();
    if (blob) {
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `Simulacion_Cronograma_${new Date().getTime()}.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    }
  }

  async compartirImagen() {
    const blob = await this.generarPdfSimulacion();
    if (blob) {
      const file = new File([blob], 'Simulacion_Cronograma.pdf', { type: 'application/pdf' });
      if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({
            title: 'Simulación de Cronograma',
            text: 'Aquí está mi simulación de cronograma de INFINYCAPITAL.',
            files: [file]
          });
        } catch (error) {
          console.error('Error al compartir', error);
        }
      } else {
        alert('La opción de compartir no está soportada en este navegador o dispositivo. Puedes descargar el PDF.');
      }
    }
  }

  onSubmit() {
    this.errorToast = false; // Reset error toast

    if (this.formulario.invalid) {
      Object.keys(this.formulario.controls).forEach(key => {
        this.formulario.get(key)?.markAsTouched();
      });
      this.mostrarError('Por favor complete todos los campos obligatorios correctamente.');
      return;
    }

    this.cargando = true;
    const req = this.formulario.value;
    
    // Parse numeric values
    if (req.tipoCreditoId) req.tipoCreditoId = parseInt(req.tipoCreditoId, 10);
    if (req.monedaId) req.monedaId = parseInt(req.monedaId, 10);
    
    // Sincronizar domicilio para compatibilidad con backend
    if (req.direccion) req.domicilio = req.direccion;

    // Transformar todos los campos de texto a mayúsculas antes de enviar, excepto el email
    Object.keys(req).forEach(key => {
      if (typeof req[key] === 'string' && key !== 'email') {
        req[key] = req[key].toUpperCase();
      }
    });

    this.creditoService.crearCreditoDirecto(req).subscribe({
      next: (res) => {
        const tieneCambiosFotos = this.fotosDomicilioNuevas.length > 0 || this.fotosDomicilioHuboCambios;
        if (tieneCambiosFotos && req.numeroDocumento) {
          const archivos = this.fotosDomicilioNuevas.map(f => f.file);
          this.clienteService.buscarPorDocumento(req.numeroDocumento).subscribe({
            next: (cliente) => {
              if (cliente?.id) {
                this.clienteService.subirFotosUbicacion(cliente.id, archivos, this.fotosDomicilioExistentes).subscribe({
                  next: () => this.finalizarCreacionCredito(res.mensaje || 'Crédito creado y fotos del domicilio guardadas'),
                  error: () => this.finalizarCreacionCredito(
                    (res.mensaje || 'Crédito creado correctamente') + ' (no se pudieron subir las fotos del domicilio)'
                  )
                });
              } else {
                this.finalizarCreacionCredito(res.mensaje || 'Crédito creado correctamente');
              }
            },
            error: () => this.finalizarCreacionCredito(
              (res.mensaje || 'Crédito creado correctamente') + ' (no se pudieron asociar las fotos del domicilio)'
            )
          });
          return;
        }

        this.finalizarCreacionCredito(res.mensaje || 'Crédito creado correctamente');
      },
      error: (err) => {
        this.cargando = false;
        console.error('Error al registrar crédito', err);
        // Manejar ValidacionNegocioException o errores 400
        if (err.status === 400 && err.error && err.error.error) {
          this.mostrarError(err.error.error);
        } else {
          this.mostrarError('Hubo un error al registrar el crédito: ' + (err.error?.message || err.error?.error || err.message));
        }
      }
    });
  }

  private finalizarCreacionCredito(mensaje: string) {
    this.cargando = false;
    this.exito = true;
    this.mensajeExito = mensaje;
    this.notificationService.recargar();
    localStorage.removeItem(this.DRAFT_KEY);
    this.limpiarFotosDomicilioNuevas();
    setTimeout(() => this.router.navigate(['/dashboard/admin/cartera']), 2000);
  }

  ngOnDestroy(): void {
    this.limpiarFotosDomicilioNuevas();
  }

  get totalFotosDomicilio(): number {
    return this.fotosDomicilioExistentes.length + this.fotosDomicilioNuevas.length;
  }

  onFotosDomicilioSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;

    const disponibles = this.MAX_FOTOS_DOMICILIO - this.totalFotosDomicilio;
    if (disponibles <= 0) {
      this.mostrarError(`Solo se permiten máximo ${this.MAX_FOTOS_DOMICILIO} fotos del domicilio.`);
      input.value = '';
      return;
    }

    const seleccionados = Array.from(input.files);
    if (seleccionados.length > disponibles) {
      this.mostrarError(`Solo puedes agregar ${disponibles} foto(s) más (máximo ${this.MAX_FOTOS_DOMICILIO} en total).`);
    }

    for (const file of seleccionados.slice(0, disponibles)) {
      if (!file.type.startsWith('image/')) {
        this.mostrarError('Solo se permiten archivos de imagen (JPG, PNG, WEBP).');
        continue;
      }
      this.fotosDomicilioNuevas.push({
        file,
        previewUrl: URL.createObjectURL(file)
      });
    }

    input.value = '';
    this.cdr.detectChanges();
  }

  eliminarFotoDomicilioExistente(index: number): void {
    this.fotosDomicilioExistentes.splice(index, 1);
    this.fotosDomicilioHuboCambios = true;
    this.cdr.detectChanges();
  }

  eliminarFotoDomicilioNueva(index: number): void {
    const removed = this.fotosDomicilioNuevas.splice(index, 1)[0];
    if (removed) {
      URL.revokeObjectURL(removed.previewUrl);
    }
    this.cdr.detectChanges();
  }

  private limpiarFotosDomicilioNuevas(): void {
    for (const item of this.fotosDomicilioNuevas) {
      URL.revokeObjectURL(item.previewUrl);
    }
    this.fotosDomicilioNuevas = [];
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

  private mostrarError(mensaje: string) {
    this.mensajeErrorToast = mensaje;
    this.errorToast = true;
    setTimeout(() => {
      this.errorToast = false;
    }, 4000);
  }

  private mostrarExitoTemporal(mensaje: string) {
    this.mensajeExito = mensaje;
    this.exito = true;
    setTimeout(() => {
      this.exito = false;
    }, 4000);
  }
}
