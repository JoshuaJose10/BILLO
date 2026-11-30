import { MaterialCommunityIcons } from '@expo/vector-icons';
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import Boton from '../components/Boton';
import SelectorFecha from '../components/SelectorFecha';
import ChipSelector from '../components/ChipSelector';
import ChipServicio from '../components/ChipServicio';
import EstadoPantalla from '../components/EstadoPantalla';
import HojaInferior from '../components/HojaInferior';
import Input from '../components/Input';
import MontoGrande from '../components/MontoGrande';
import PanelHoja from '../components/PanelHoja';
import SelectorSegmentado from '../components/SelectorSegmentado';
import TecladoNumerico from '../components/TecladoNumerico';
import { guardarUltimoTipoCambio, useDivisasService } from '../services/divisas';
import { useMembresiasService } from '../services/membresias';
import { useTarjetasService } from '../services/tarjetas';
import { useActualizarWidget } from '../widget/useActualizarWidget';
import { espacios, radios } from '../theme/colors';
import { useEstilos, useTema } from '../theme/TemaContext';
import { fonts } from '../theme/fonts';
import { tipografia } from '../theme/tipografia';
import {
  calcularEquivalenteMxn,
  MONEDA_DEFECTO,
  MONEDAS_DISPONIBLES,
  prepararDatosMembresia,
} from '../utils/divisas';
import { mensajeError } from '../utils/errores';
import { vistaLista } from '../utils/estadoCarga';
import { fechaLocalISO, parsearFechaLocal } from '../utils/fechas';
import { fechaRelativa, formatearMonto, LOCALE, resumirTexto } from '../utils/formato';
import {
  calcularProximoCobroDesdePago,
  detectarServicioRepetido,
  fechaCobroCiclo,
  filtrarCatalogo,
  formatearDiaMes,
  resumenPagosMembresia,
  sugerenciasCatalogo,
  textoCostoCompartido,
  validarMembresia,
} from '../utils/membresias';
import { aplicarTecla, montoDesdeTexto, textoDesdeMonto } from '../utils/monto';
import { etiquetaTarjeta, etiquetaTipoTarjeta } from '../utils/tarjetas';

// Al crear (HU-84): con «Ya la pagué» la fecha es la del último pago y el próximo cobro se calcula.
const OPCIONES_PAGO = [
  { valor: 'pagada', etiqueta: 'Ya la pagué' },
  { valor: 'pendiente', etiqueta: 'Aún no la pago' },
];

const OPCIONES_FRECUENCIA = [
  { valor: 'mensual', etiqueta: 'Mensual', icono: 'calendar-month-outline' },
  { valor: 'anual', etiqueta: 'Anual', icono: 'calendar-range-outline' },
];

// Límite de la columna membresias.nombre (VARCHAR(255)).
const NOMBRE_MAX = 255;

// Hoja para agregar o editar una membresía / suscripción (RF5). Mismo esquema que Nuevo gasto
// (HU-81): chips de nombre, frecuencia y fecha arriba, el costo con MontoGrande y el teclado
// numérico, y (al agregar) el catálogo de servicios en la fila donde Nuevo gasto pone las
// categorías: elegir uno llena nombre, costo sugerido y servicio_id.
export default function MembresiaScreen({ navigation, route }) {
  const { colors, esOscuro } = useTema();
  const styles = useEstilos(crearEstilos);
  const {
    listarCatalogo,
    listarMembresias,
    crearMembresia,
    actualizarMembresia,
    eliminarMembresia,
    pausarMembresia,
    reactivarMembresia,
    marcarPagada,
    listarPagos,
  } = useMembresiasService();
  const { listarTarjetas } = useTarjetasService();
  const actualizarWidgetResumen = useActualizarWidget();

  const membresiaEditada = route.params?.membresia;
  const editando = Boolean(membresiaEditada);
  const estaPausada = membresiaEditada?.estado === 'pausada';

  const [membresiasExistentes, setMembresiasExistentes] = useState(
    () => route.params?.membresiasExistentes ?? [],
  );

  useEffect(() => {
    let activo = true;
    listarMembresias()
      .then((items) => {
        if (!activo) return;
        setMembresiasExistentes(items || []);
      })
      .catch(() => {});
    return () => {
      activo = false;
    };
  }, [listarMembresias]);

  const { obtenerTipoCambio } = useDivisasService();

  const [moneda, setMoneda] = useState(() => membresiaEditada?.moneda || MONEDA_DEFECTO);
  const [tipoCambio, setTipoCambio] = useState(() => membresiaEditada?.tipo_cambio ?? null);
  const [cargandoTipoCambio, setCargandoTipoCambio] = useState(false);
  const [avisoTipoCambio, setAvisoTipoCambio] = useState('');

  const [nombre, setNombre] = useState(() => membresiaEditada?.nombre ?? '');
  const [texto, setTexto] = useState(() => {
    if (!editando) return '';
    const valor =
      membresiaEditada.moneda &&
      membresiaEditada.moneda !== 'MXN' &&
      membresiaEditada.monto_original != null
        ? membresiaEditada.monto_original
        : membresiaEditada.costo;
    return textoDesdeMonto(valor);
  });
  const [frecuencia, setFrecuencia] = useState(() => membresiaEditada?.frecuencia ?? 'mensual');
  const [fecha, setFecha] = useState(() => {
    const fStr = fechaCobroCiclo(membresiaEditada);
    return fStr ? parsearFechaLocal(fStr) : new Date();
  });
  const [pago, setPago] = useState('pagada');
  // Al editar no hay selector: la fecha siempre es la próxima de cobro.
  const conPago = !editando && pago === 'pagada';
  const fechaISO = fechaLocalISO(fecha);
  const proximoCobroISO = conPago ? calcularProximoCobroDesdePago(fechaISO, frecuencia) : fechaISO;
  const tituloFecha = conPago ? '¿Cuándo la pagaste?' : 'Próxima fecha de cobro';
  // El último pago no puede ser en el futuro.
  const fechaMaxima = conPago ? new Date() : undefined;
  const cambiarPago = (valor) => {
    setPago(valor);
    if (valor === 'pagada' && fecha > new Date()) setFecha(new Date());
  };
  const [servicioId, setServicioId] = useState(() => membresiaEditada?.servicio_id ?? null);
  const [tarjetaId, setTarjetaId] = useState(() => membresiaEditada?.tarjeta_id ?? null);
  const [personas, setPersonas] = useState(() => membresiaEditada?.personas ?? 1); // HU-76
  const [tarjetas, setTarjetas] = useState([]);
  const [estadoTarjetas, setEstadoTarjetas] = useState('cargando');
  const [errorTarjetas, setErrorTarjetas] = useState(null);
  const [intentoTarjetas, setIntentoTarjetas] = useState(0);
  const [panel, setPanel] = useState(null); // 'nombre' | 'frecuencia' | 'fecha' | 'moneda' | 'tarjeta'
  const tarjetaElegida = tarjetas.find((t) => t.id === tarjetaId);
  const reintentarTarjetas = () => {
    setEstadoTarjetas('cargando');
    setIntentoTarjetas((intento) => intento + 1);
  };

  useEffect(() => {
    let activo = true;
    listarTarjetas()
      .then((lista) => {
        if (!activo) return;
        setTarjetas(lista);
        setErrorTarjetas(null);
        setEstadoTarjetas('listo');
      })
      .catch((error) => {
        if (!activo) return;
        setErrorTarjetas(error);
        setEstadoTarjetas('error');
      });
    return () => {
      activo = false;
    };
  }, [listarTarjetas, intentoTarjetas]);

  // Si editamos una suscripción con moneda extranjera, guardamos su tipo de cambio como último conocido
  useEffect(() => {
    if (membresiaEditada?.moneda && membresiaEditada?.tipo_cambio) {
      guardarUltimoTipoCambio(membresiaEditada.moneda, membresiaEditada.tipo_cambio);
    }
  }, [membresiaEditada]);

  // Catálogo (solo al agregar): 'cargando' | 'listo' | 'error'. Un error ya no se traga en
  // silencio: se muestra con Reintentar, y una lista vacía dice que no hay servicios (HU-80).
  const [catalogo, setCatalogo] = useState([]);
  const [estadoCatalogo, setEstadoCatalogo] = useState('cargando');
  const [errorCatalogo, setErrorCatalogo] = useState(null);
  const [intentoCatalogo, setIntentoCatalogo] = useState(0);

  const [errores, setErrores] = useState({});
  const [errorApi, setErrorApi] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [eliminando, setEliminando] = useState(false);
  const [pausando, setPausando] = useState(false);
  const [marcandoPagada, setMarcandoPagada] = useState(false);
  const [pagos, setPagos] = useState([]);
  const [estadoPagos, setEstadoPagos] = useState(editando ? 'cargando' : 'listo');
  const [errorPagos, setErrorPagos] = useState('');
  const [intentoPagos, setIntentoPagos] = useState(0);
  const enviando = useRef(false);
  const hojaRef = useRef(null);

  const ocupado = guardando || eliminando || pausando || marcandoPagada;

  useEffect(() => {
    if (!editando || !membresiaEditada?.id) return;
    let activo = true;
    listarPagos(membresiaEditada.id)
      .then((items) => {
        if (!activo) return;
        setPagos(items);
        setEstadoPagos('listo');
      })
      .catch((error) => {
        if (!activo) return;
        setErrorPagos(mensajeError(error?.code, error?.message));
        setEstadoPagos('error');
      });

    return () => {
      activo = false;
    };
  }, [editando, membresiaEditada?.id, listarPagos, intentoPagos]);

  const reintentarPagos = () => {
    setErrorPagos('');
    setEstadoPagos('cargando');
    setIntentoPagos((n) => n + 1);
  };

  const resumenPagos = useMemo(() => resumenPagosMembresia(pagos, 5), [pagos]);

  // Cargar catálogo de servicios predefinidos si estamos agregando
  useEffect(() => {
    if (editando) return;
    let activo = true;
    listarCatalogo()
      .then((items) => {
        if (!activo) return;
        setCatalogo(items);
        setEstadoCatalogo('listo');
      })
      .catch((error) => {
        if (!activo) return;
        setErrorCatalogo(error);
        setEstadoCatalogo('error');
      });

    return () => {
      activo = false;
    };
  }, [editando, listarCatalogo, intentoCatalogo]);

  const reintentarCatalogo = () => {
    setEstadoCatalogo('cargando');
    setIntentoCatalogo((n) => n + 1);
  };

  const vistaCatalogo = vistaLista(estadoCatalogo, catalogo);

  // Buscador del catálogo (HU-72). Mientras el campo tiene el foco, ocultamos el teclado numérico
  // y el botón principal para priorizar la barra de búsqueda y los resultados sobre el teclado del sistema.
  const [busqueda, setBusqueda] = useState('');
  const [buscando, setBuscando] = useState(false);
  const catalogoFiltrado = useMemo(() => filtrarCatalogo(catalogo, busqueda), [catalogo, busqueda]);
  // Sugerencias al escribir el nombre (HU-85): solo con el catálogo ya cargado.
  const sugerencias = useMemo(
    () => (vistaCatalogo === 'lista' ? sugerenciasCatalogo(catalogo, nombre) : []),
    [vistaCatalogo, catalogo, nombre],
  );

  const limpiarError = (...campos) => {
    if (campos.some((c) => errores[c])) {
      setErrores((prev) => {
        const siguiente = { ...prev };
        campos.forEach((c) => delete siguiente[c]);
        return siguiente;
      });
    }
    if (errorApi) setErrorApi('');
  };

  const alPulsarTecla = (tecla) => {
    setTexto((actual) => aplicarTecla(actual, tecla));
    limpiarError('costo');
  };

  const seleccionarDelCatalogo = (item) => {
    Keyboard.dismiss();
    setServicioId(item.id);
    setNombre(item.nombre);
    setTexto(textoDesdeMonto(item.costo_sugerido));
    setMoneda('MXN');
    setTipoCambio(null);
    setAvisoTipoCambio('');
    limpiarError('nombre', 'costo');
  };

  // Fila de chips del catálogo: la usan «Elegir del catálogo» y las sugerencias del nombre.
  const filaServicios = (items, alElegir = seleccionarDelCatalogo) => (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      style={styles.filaScroll}
      contentContainerStyle={styles.filaCatalogo}
    >
      {items.map((item) => (
        <ChipServicio
          key={item.id}
          nombre={item.nombre}
          monto={item.costo_sugerido}
          seleccionado={servicioId === item.id}
          onPress={() => alElegir(item)}
        />
      ))}
    </ScrollView>
  );

  const seleccionarMoneda = async (codigoMoneda) => {
    setPanel(null);
    if (codigoMoneda === 'MXN') {
      setMoneda('MXN');
      setTipoCambio(null);
      setAvisoTipoCambio('');
      return;
    }

    setMoneda(codigoMoneda);
    setCargandoTipoCambio(true);
    setAvisoTipoCambio('');

    try {
      const resp = await obtenerTipoCambio(codigoMoneda);
      // El servidor acepta máximo 6 decimales en el tipo de cambio
      setTipoCambio(Number(Number(resp.tipo_cambio).toFixed(6)));
      setCargandoTipoCambio(false);
      if (resp.desactualizado) {
        setAvisoTipoCambio('Sin conexión a la fuente: usando el último tipo de cambio conocido.');
      } else {
        setAvisoTipoCambio('');
      }
    } catch {
      setCargandoTipoCambio(false);
      setTipoCambio(null);
      setMoneda('MXN');
      setAvisoTipoCambio(
        'Tipo de cambio no disponible en este momento. Puedes continuar capturando en MXN.',
      );
    }
  };

  const abrirFecha = () => {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: fecha,
        mode: 'date',
        maximumDate: fechaMaxima,
        onValueChange: (_evento, nueva) => setFecha(nueva),
      });
    } else {
      setPanel('fecha');
    }
  };

  const guardar = async (forzar = false) => {
    if (enviando.current) return;

    // El teclado deja textos como "12." o "": se validan como número (igual que Nuevo gasto).
    const fechaCobroISO = proximoCobroISO;
    const validacion = validarMembresia({
      nombre,
      costoTexto: String(montoDesdeTexto(texto)),
      fechaCobro: fechaCobroISO,
    });

    const nuevos = { ...validacion.errores };
    if (moneda !== 'MXN' && !tipoCambio) {
      nuevos.costo = 'Esperando tipo de cambio o cambia a MXN';
    }

    if (!validacion.valido || nuevos.costo) {
      setErrores(nuevos);
      setErrorApi('');
      return;
    }

    const payload = {
      ...prepararDatosMembresia({
        servicioId,
        nombre: nombre.trim(),
        costoOriginal: validacion.costo,
        moneda,
        tipoCambio,
        frecuencia,
        fechaCobro: fechaCobroISO,
        tarjetaId,
      }),
      personas,
      // HU-95: el backend llena el historial desde el pago (solo al crear con «Ya la pagué»).
      ...(conPago ? { fecha_ultimo_pago: fechaISO } : {}),
    };

    // Aviso de servicio repetido (HU-74)
    if (!forzar) {
      let listaActual = membresiasExistentes;
      try {
        const frescas = await listarMembresias();
        if (Array.isArray(frescas)) {
          listaActual = frescas;
          setMembresiasExistentes(frescas);
        }
      } catch {
        // En caso de corte de red, usar la lista existente
      }

      const repetido = detectarServicioRepetido(
        payload,
        listaActual,
        editando ? membresiaEditada.id : null,
      );

      if (repetido.repetido) {
        Alert.alert('Servicio repetido', `Ya tienes ${repetido.nombreServicio}, ¿es otro plan?`, [
          { text: 'Cancelar', style: 'cancel' },
          {
            text: 'Guardar de todos modos',
            onPress: () => guardar(true),
          },
        ]);
        return;
      }
    }

    enviando.current = true;
    setGuardando(true);
    setErrorApi('');

    try {
      if (editando) {
        await actualizarMembresia(membresiaEditada.id, payload);
      } else {
        await crearMembresia(payload);
      }
      actualizarWidgetResumen();
      route.params?.onGuardado?.();
      enviando.current = false;
      hojaRef.current?.cerrar();
    } catch (error) {
      enviando.current = false;
      setGuardando(false);
      setErrorApi(mensajeError(error?.code, error?.message));
    }
  };

  const alternarPausar = async () => {
    if (enviando.current || !editando) return;
    enviando.current = true;
    setPausando(true);
    setErrorApi('');

    try {
      if (estaPausada) {
        await reactivarMembresia(membresiaEditada.id);
      } else {
        await pausarMembresia(membresiaEditada.id);
      }
      actualizarWidgetResumen();
      enviando.current = false;
      hojaRef.current?.cerrar();
    } catch (error) {
      enviando.current = false;
      setPausando(false);
      setErrorApi(mensajeError(error?.code, error?.message));
    }
  };

  const eliminar = async () => {
    if (enviando.current || !editando) return;
    enviando.current = true;
    setEliminando(true);
    setErrorApi('');

    try {
      await eliminarMembresia(membresiaEditada.id);
      actualizarWidgetResumen();
      route.params?.onGuardado?.();
      enviando.current = false;
      hojaRef.current?.cerrar();
    } catch (error) {
      enviando.current = false;
      setEliminando(false);
      setErrorApi(mensajeError(error?.code, error?.message));
    }
  };

  const confirmarEliminar = () => {
    if (enviando.current) return;
    Alert.alert('¿Eliminar suscripción?', 'Esta acción no se puede deshacer.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Eliminar', style: 'destructive', onPress: eliminar },
    ]);
  };

  const confirmarMarcarPagada = () => {
    if (enviando.current || !editando) return;
    Alert.alert('¿Marcar como pagada?', 'El próximo cobro avanzará al siguiente ciclo.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Marcar pagada',
        onPress: async () => {
          enviando.current = true;
          setMarcandoPagada(true);
          setErrorApi('');
          try {
            await marcarPagada(membresiaEditada.id);
            actualizarWidgetResumen();
            enviando.current = false;
            hojaRef.current?.cerrar();
          } catch (error) {
            enviando.current = false;
            setMarcandoPagada(false);
            setErrorApi(mensajeError(error?.code, error?.message));
          }
        },
      },
    ]);
  };

  const frecuenciaActual =
    OPCIONES_FRECUENCIA.find((f) => f.valor === frecuencia) || OPCIONES_FRECUENCIA[0];
  const fechaTexto = `${conPago ? 'Pagué' : 'Cobro'} ${formatearDiaMes(fechaISO)}`;
  const nombreTexto = nombre.trim() ? resumirTexto(nombre) : 'Nombre';
  const errorFormulario = errores.nombre || errores.fecha;

  const montoIngresado = montoDesdeTexto(texto);
  const equivalenteMxn =
    moneda !== 'MXN' && tipoCambio && montoIngresado > 0
      ? calcularEquivalenteMxn(montoIngresado, tipoCambio)
      : null;
  const textoCompartido =
    montoIngresado > 0
      ? textoCostoCompartido({ costo: equivalenteMxn ?? montoIngresado, personas })
      : null;
  // − / + del panel de personas (HU-76): 1 a 10, toque de 44×52 con el estilo `opcion`.
  const botonPersonas = (paso) => {
    const limite = paso < 0 ? personas <= 1 : personas >= 10;
    return (
      <Pressable
        onPress={() => setPersonas((p) => p + paso)}
        disabled={limite}
        accessibilityRole="button"
        accessibilityLabel={paso < 0 ? 'Quitar una persona' : 'Agregar una persona'}
        accessibilityState={{ disabled: limite }}
        style={({ pressed }) => [styles.opcion, pressed ? styles.opcionPresionada : null]}
      >
        <MaterialCommunityIcons
          name={paso < 0 ? 'minus' : 'plus'}
          size={28}
          color={limite ? colors.outline : colors.text}
        />
      </Pressable>
    );
  };

  return (
    <HojaInferior
      ref={hojaRef}
      titulo={editando ? 'Editar suscripción' : 'Nueva suscripción'}
      etiquetaFondo={editando ? 'Cerrar editar suscripción' : 'Cerrar nueva suscripción'}
      onCerrada={() => navigation.goBack()}
      bloqueada={ocupado}
    >
      <ScrollView
        style={styles.cuerpoScroll}
        contentContainerStyle={styles.cuerpoContenido}
        keyboardShouldPersistTaps="handled"
        nestedScrollEnabled
      >
        {editando ? null : (
          <SelectorSegmentado
            opciones={OPCIONES_PAGO}
            valor={pago}
            onCambiar={cambiarPago}
            accessibilityLabel="¿Ya pagaste esta suscripción?"
            style={styles.selectorPago}
          />
        )}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.filaScroll}
          contentContainerStyle={styles.filaChips}
        >
          <ChipSelector
            icono="cash-multiple"
            etiqueta={moneda}
            chevron
            onPress={() => setPanel('moneda')}
            accessibilityLabel={`Moneda: ${moneda}`}
          />
          <ChipSelector
            icono="card-text-outline"
            etiqueta={nombreTexto}
            onPress={() => setPanel('nombre')}
            accessibilityLabel={nombre.trim() ? `Nombre: ${nombre.trim()}` : 'Escribir nombre'}
          />
          <ChipSelector
            icono={frecuenciaActual.icono}
            etiqueta={frecuenciaActual.etiqueta}
            chevron
            onPress={() => setPanel('frecuencia')}
            accessibilityLabel={`Frecuencia de cobro: ${frecuenciaActual.etiqueta}`}
          />
          <ChipSelector
            icono="account-multiple-outline"
            etiqueta={`${personas} ${personas === 1 ? 'persona' : 'personas'}`}
            chevron
            onPress={() => setPanel('personas')}
            accessibilityLabel={`Se divide entre ${personas} ${personas === 1 ? 'persona' : 'personas'}`}
          />
          <ChipSelector
            icono="calendar-blank-outline"
            etiqueta={fechaTexto}
            chevron
            onPress={abrirFecha}
            accessibilityLabel={`${tituloFecha}: ${formatearDiaMes(fechaISO)}`}
          />
          <ChipSelector
            icono="credit-card-chip-outline"
            etiqueta={
              tarjetaElegida
                ? etiquetaTarjeta(tarjetaElegida)
                : tarjetaId != null
                  ? 'Tarjeta seleccionada'
                  : 'Tarjeta (opcional)'
            }
            chevron
            onPress={() => setPanel('tarjeta')}
            accessibilityLabel={
              tarjetaElegida
                ? `Tarjeta: ${etiquetaTarjeta(tarjetaElegida)}`
                : tarjetaId != null
                  ? 'Tarjeta seleccionada'
                  : 'Tarjeta: sin especificar'
            }
          />
        </ScrollView>
        {conPago ? (
          <Text style={styles.notaCampo}>Próximo cobro: {formatearDiaMes(proximoCobroISO)}</Text>
        ) : null}
        {errorFormulario ? (
          <Text style={[styles.notaCampo, styles.errorCampo]}>{errorFormulario}</Text>
        ) : null}

        <View style={styles.zonaMonto}>
          <MontoGrande
            texto={texto}
            error={!!errores.costo}
            etiqueta={moneda === 'MXN' ? 'Costo' : `Costo en ${moneda}`}
            moneda={moneda}
          />
          {cargandoTipoCambio ? (
            <View style={styles.filaEquivalente}>
              <ActivityIndicator size="small" color={colors.textSecondary} />
              <Text style={styles.textoTasa}>Consultando tipo de cambio...</Text>
            </View>
          ) : tipoCambio && montoIngresado > 0 ? (
            <View style={styles.filaEquivalente}>
              <MaterialCommunityIcons
                name="swap-horizontal"
                size={16}
                color={colors.textSecondary}
              />
              <Text style={styles.textoEquivalente}>≈ {formatearMonto(equivalenteMxn)} MXN</Text>
              <Text style={styles.textoTasa}>
                (1 {moneda} = ${tipoCambio.toFixed(4)} MXN)
              </Text>
            </View>
          ) : tipoCambio ? (
            <View style={styles.filaEquivalente}>
              <Text style={styles.textoTasa}>
                Tipo de cambio: 1 {moneda} = ${tipoCambio.toFixed(4)} MXN
              </Text>
            </View>
          ) : null}
          {/* HU-76: tu parte, en su propia línea bajo el equivalente de divisa */}
          {textoCompartido ? (
            <View style={styles.filaEquivalente}>
              <Text style={styles.textoEquivalente}>{textoCompartido}</Text>
            </View>
          ) : null}
        </View>
        {avisoTipoCambio ? (
          <View style={styles.avisoTipoCambioContenedor}>
            <MaterialCommunityIcons name="information-outline" size={16} color={colors.alerta} />
            <Text style={styles.avisoTipoCambioTexto}>{avisoTipoCambio}</Text>
          </View>
        ) : null}
        {errores.costo ? (
          <Text style={[styles.notaCampo, styles.errorCampo]}>{errores.costo}</Text>
        ) : null}

        {/* Catálogo de servicios (solo al agregar), en el lugar de las categorías de Nuevo gasto */}
        {!editando ? (
          <View style={styles.zonaCatalogo}>
            {vistaCatalogo !== 'lista' ? (
              <EstadoPantalla
                estado={vistaCatalogo}
                error={errorCatalogo}
                titulo={
                  vistaCatalogo === 'cargando'
                    ? 'Cargando catálogo…'
                    : 'No hay servicios en el catálogo'
                }
                onReintentar={reintentarCatalogo}
                compacta
              />
            ) : (
              <>
                <Input
                  icono="magnify"
                  value={busqueda}
                  onChangeText={setBusqueda}
                  limpiable
                  placeholder="Buscar servicio o plan"
                  accessibilityLabel="Buscar en el catálogo"
                  returnKeyType="search"
                  onSubmitEditing={Keyboard.dismiss}
                  onFocus={() => setBuscando(true)}
                  onBlur={() => setBuscando(false)}
                />
                {catalogoFiltrado.length === 0 ? (
                  <Text style={styles.textoEstado} accessibilityLiveRegion="polite">
                    Sin coincidencias
                  </Text>
                ) : (
                  filaServicios(catalogoFiltrado)
                )}
              </>
            )}
          </View>
        ) : null}

        {buscando ? null : (
          <>
            <View style={styles.zonaTeclado}>
              <TecladoNumerico onTecla={alPulsarTecla} disabled={ocupado} />
            </View>

            {errorApi ? <Text style={styles.errorApi}>{errorApi}</Text> : null}
            <Boton
              titulo={editando ? 'Guardar cambios' : 'Guardar suscripción'}
              icono="check"
              onPress={() => guardar()}
              cargando={guardando}
              disabled={ocupado}
              compacto
            />
          </>
        )}
        {editando && !buscando ? (
          <View style={styles.zonaHistorial}>
            <View style={styles.historialEncabezado}>
              <Text style={styles.historialTitulo}>Historial de pagos</Text>
              {estadoPagos === 'listo' && resumenPagos.cantidad > 0 ? (
                <Text style={styles.historialTotal}>
                  Total {formatearMonto(resumenPagos.totalPagado)}
                </Text>
              ) : null}
            </View>

            {estadoPagos === 'cargando' ? (
              <View style={styles.estadoCatalogo}>
                <ActivityIndicator size="small" color={colors.textSecondary} />
                <Text style={styles.textoEstado}>Cargando pagos…</Text>
              </View>
            ) : null}

            {estadoPagos === 'error' ? (
              <Pressable
                onPress={reintentarPagos}
                style={styles.estadoCatalogo}
                accessibilityRole="button"
                accessibilityLabel="Reintentar carga de historial de pagos"
              >
                <Text style={[styles.textoEstado, styles.textoEstadoFlexible]}>
                  {errorPagos || 'No se pudo cargar el historial. Toca para reintentar'}
                </Text>
                <Text style={styles.historialReintentar}>Reintentar</Text>
              </Pressable>
            ) : null}

            {estadoPagos === 'listo' && resumenPagos.cantidad === 0 ? (
              <Text style={styles.textoEstado}>Aún no hay pagos registrados</Text>
            ) : null}

            {estadoPagos === 'listo' && resumenPagos.recientes.length > 0 ? (
              <View style={styles.timelineLista}>
                {resumenPagos.recientes.map((pago, indice) => {
                  const esUltimo = indice === resumenPagos.recientes.length - 1;
                  return (
                    <View key={pago.id} style={styles.timelineFila}>
                      <View style={styles.timelineEje}>
                        <View
                          style={[
                            styles.timelinePunto,
                            indice === 0 ? styles.timelinePuntoReciente : null,
                          ]}
                        />
                        {!esUltimo ? <View style={styles.timelineLinea} /> : null}
                      </View>
                      <View
                        style={[
                          styles.timelineContenido,
                          !esUltimo ? styles.timelineContenidoEspacio : null,
                        ]}
                      >
                        <Text style={styles.timelineFecha}>{fechaRelativa(pago.fecha)}</Text>
                        <Text style={styles.timelineMonto}>{formatearMonto(pago.monto)}</Text>
                      </View>
                    </View>
                  );
                })}
                {resumenPagos.cantidad > resumenPagos.recientes.length ? (
                  <Text style={styles.timelineMas}>
                    +{resumenPagos.cantidad - resumenPagos.recientes.length} pagos anteriores
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>
        ) : null}
        {editando ? (
          <View style={styles.zonaEliminar}>
            <Boton
              titulo={estaPausada ? 'Reactivar suscripción' : 'Pausar suscripción'}
              icono={estaPausada ? 'play-circle-outline' : 'pause-circle-outline'}
              secundario
              onPress={alternarPausar}
              cargando={pausando}
              disabled={ocupado}
            />
            <Boton
              titulo="Marcar como pagada"
              icono="check-circle-outline"
              onPress={confirmarMarcarPagada}
              cargando={marcandoPagada}
              disabled={ocupado}
              secundario
              compacto
            />
            <Boton
              titulo="Eliminar suscripción"
              icono="trash-can-outline"
              destructivo
              onPress={confirmarEliminar}
              cargando={eliminando}
              disabled={ocupado}
            />
          </View>
        ) : null}
      </ScrollView>

      {panel === 'nombre' ? (
        <PanelHoja titulo="Nombre del servicio" onCerrar={() => setPanel(null)}>
          <TextInput
            value={nombre}
            onChangeText={(valor) => {
              setNombre(valor);
              limpiarError('nombre');
            }}
            placeholder="Ej. Netflix, Spotify, Gimnasio"
            placeholderTextColor={colors.textSecondary}
            cursorColor={colors.acento}
            selectionColor={colors.acento}
            keyboardAppearance={esOscuro ? 'dark' : 'light'}
            autoCapitalize="words"
            maxLength={NOMBRE_MAX}
            autoFocus
            returnKeyType="done"
            onSubmitEditing={() => setPanel(null)}
            style={styles.inputNombre}
          />
          {sugerencias.length > 0
            ? filaServicios(sugerencias, (item) => {
                seleccionarDelCatalogo(item);
                setPanel(null);
              })
            : null}
          <Boton titulo="Listo" onPress={() => setPanel(null)} />
        </PanelHoja>
      ) : null}

      {panel === 'frecuencia' ? (
        <PanelHoja titulo="Frecuencia de cobro" onCerrar={() => setPanel(null)}>
          {OPCIONES_FRECUENCIA.map((f) => (
            <Pressable
              key={f.valor}
              onPress={() => {
                setFrecuencia(f.valor);
                setPanel(null);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: f.valor === frecuencia }}
              style={({ pressed }) => [styles.opcion, pressed ? styles.opcionPresionada : null]}
            >
              <MaterialCommunityIcons name={f.icono} size={22} color={colors.text} />
              <Text style={styles.opcionTexto}>{f.etiqueta}</Text>
              {f.valor === frecuencia ? (
                <MaterialCommunityIcons name="check" size={22} color={colors.text} />
              ) : null}
            </Pressable>
          ))}
        </PanelHoja>
      ) : null}

      {/* HU-76: − / + de 1 a 10 con el patrón de opción del panel de frecuencia */}
      {panel === 'personas' ? (
        <PanelHoja titulo="¿Entre cuántas personas se divide?" onCerrar={() => setPanel(null)}>
          <View style={styles.opcion}>
            {botonPersonas(-1)}
            <Text style={[styles.opcionTexto, { textAlign: 'center' }]}>{personas}</Text>
            {botonPersonas(1)}
          </View>
          <Boton titulo="Listo" onPress={() => setPanel(null)} />
        </PanelHoja>
      ) : null}

      {panel === 'fecha' ? (
        <PanelHoja titulo={tituloFecha} onCerrar={() => setPanel(null)}>
          <SelectorFecha
            value={fecha}
            mode="date"
            maximumDate={fechaMaxima}
            display="inline"
            themeVariant={esOscuro ? 'dark' : 'light'}
            accentColor={colors.text}
            locale={LOCALE}
            onValueChange={(_evento, nueva) => {
              setFecha(nueva);
              setPanel(null);
            }}
          />
        </PanelHoja>
      ) : null}

      {panel === 'moneda' ? (
        <PanelHoja titulo="Moneda" onCerrar={() => setPanel(null)}>
          {MONEDAS_DISPONIBLES.map((m) => (
            <Pressable
              key={m.codigo}
              onPress={() => seleccionarMoneda(m.codigo)}
              accessibilityRole="button"
              accessibilityState={{ selected: m.codigo === moneda }}
              style={({ pressed }) => [styles.opcion, pressed ? styles.opcionPresionada : null]}
            >
              <View style={styles.simboloMonedaContenedor}>
                <Text style={styles.simboloMonedaTexto}>{m.simbolo}</Text>
              </View>
              <View style={styles.monedaInfoColumna}>
                <Text style={styles.opcionTitulo}>{m.codigo}</Text>
                <Text style={styles.nombreMonedaSubtexto}>{m.nombre}</Text>
              </View>
              {m.codigo === moneda ? (
                <MaterialCommunityIcons name="check" size={22} color={colors.text} />
              ) : null}
            </Pressable>
          ))}
        </PanelHoja>
      ) : null}

      {panel === 'tarjeta' ? (
        <PanelHoja titulo="Tarjeta" onCerrar={() => setPanel(null)}>
          {estadoTarjetas !== 'listo' ? (
            <EstadoPantalla
              estado={estadoTarjetas}
              error={errorTarjetas}
              titulo="Cargando tarjetas…"
              onReintentar={reintentarTarjetas}
              compacta
            />
          ) : tarjetas.length === 0 ? (
            <EstadoPantalla estado="vacio" titulo="Sin tarjetas guardadas" compacta />
          ) : null}
          <Pressable
            onPress={() => {
              setTarjetaId(null);
              setPanel(null);
            }}
            accessibilityRole="button"
            accessibilityState={{ selected: tarjetaId == null }}
            style={({ pressed }) => [styles.opcion, pressed ? styles.opcionPresionada : null]}
          >
            <MaterialCommunityIcons
              name="credit-card-off-outline"
              size={22}
              color={colors.textSecondary}
            />
            <Text style={styles.opcionTexto}>Sin especificar</Text>
            {tarjetaId == null ? (
              <MaterialCommunityIcons name="check" size={22} color={colors.text} />
            ) : null}
          </Pressable>
          {tarjetas.map((t) => (
            <Pressable
              key={t.id}
              onPress={() => {
                setTarjetaId(t.id);
                setPanel(null);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: t.id === tarjetaId }}
              style={({ pressed }) => [styles.opcion, pressed ? styles.opcionPresionada : null]}
            >
              <MaterialCommunityIcons
                name={t.tipo === 'credito' ? 'credit-card-chip-outline' : 'credit-card-outline'}
                size={22}
                color={colors.text}
              />
              <View style={styles.monedaInfoColumna}>
                <Text style={styles.opcionTitulo}>{etiquetaTarjeta(t)}</Text>
                <Text style={styles.nombreMonedaSubtexto}>{etiquetaTipoTarjeta(t.tipo)}</Text>
              </View>
              {t.id === tarjetaId ? (
                <MaterialCommunityIcons name="check" size={22} color={colors.text} />
              ) : null}
            </Pressable>
          ))}
        </PanelHoja>
      ) : null}
    </HojaInferior>
  );
}

const crearEstilos = (colors) =>
  StyleSheet.create({
    // Filas con scroll horizontal hasta el borde de la hoja (px-5), como Nuevo gasto
    filaScroll: {
      marginHorizontal: -espacios.margen,
      flexGrow: 0,
    },
    filaChips: {
      gap: espacios.sm,
      paddingHorizontal: espacios.margen,
      paddingTop: 10,
    },
    filaCatalogo: {
      gap: 6,
      paddingHorizontal: espacios.margen,
      paddingVertical: 2,
    },
    zonaMonto: {
      marginTop: espacios.sm,
      marginBottom: espacios.sm,
    },
    zonaCatalogo: {
      minHeight: 32,
      justifyContent: 'center',
      marginBottom: espacios.sm,
    },
    estadoCatalogo: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    textoEstado: {
      ...tipografia.bodyMd,
      color: colors.textSecondary,
    },
    textoEstadoFlexible: {
      flex: 1,
    },
    // Texto bajo un campo: «Próximo cobro: …» y, con errorCampo encima, los errores.
    notaCampo: {
      ...tipografia.bodySm,
      color: colors.textSecondary,
      marginTop: espacios.xs,
    },
    errorCampo: {
      color: colors.alertaTexto,
    },
    selectorPago: {
      marginTop: espacios.xs,
    },
    zonaTeclado: {
      marginBottom: 10,
    },
    zonaEliminar: {
      marginTop: 10,
      gap: 10,
    },
    errorApi: {
      ...tipografia.bodyMd,
      color: colors.alertaTexto,
      textAlign: 'center',
      marginBottom: 10,
    },
    // Chip de servicio: mismas medidas que ChipCategoria (px-3 py-1.5 rounded-xl)
    // Opciones del panel de frecuencia (como el de método de pago)
    opcion: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      paddingVertical: 12,
      paddingHorizontal: espacios.sm,
      borderRadius: radios.xl,
    },
    opcionPresionada: {
      backgroundColor: colors.border,
    },
    opcionTexto: {
      ...tipografia.bodyLg,
      flex: 1,
      color: colors.text,
    },
    opcionTitulo: {
      fontFamily: fonts.sansSemiBold,
      color: colors.text,
      fontSize: 15,
      lineHeight: 20,
    },
    inputNombre: {
      ...tipografia.bodyLg,
      height: 48,
      paddingHorizontal: 14,
      borderRadius: 14,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      color: colors.text,
      marginBottom: 14,
    },
    filaEquivalente: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      marginTop: 8,
      flexWrap: 'wrap',
    },
    textoEquivalente: {
      fontFamily: fonts.monoMedium,
      fontSize: 14,
      color: colors.text,
    },
    textoTasa: {
      fontFamily: fonts.sans,
      fontSize: 12,
      color: colors.textSecondary,
    },
    avisoTipoCambioContenedor: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surfaceLow,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: radios.xl,
      marginBottom: 8,
      gap: 6,
      borderWidth: 1,
      borderColor: colors.border,
    },
    avisoTipoCambioTexto: {
      fontFamily: fonts.sans,
      fontSize: 12,
      color: colors.textSecondary,
      flex: 1,
    },
    simboloMonedaContenedor: {
      width: 32,
      height: 32,
      borderRadius: radios.full,
      backgroundColor: colors.surfaceLow,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    },
    simboloMonedaTexto: {
      fontFamily: fonts.monoMedium,
      fontSize: 14,
      color: colors.text,
    },
    monedaInfoColumna: {
      flex: 1,
      gap: 2,
    },
    nombreMonedaSubtexto: {
      fontFamily: fonts.sans,
      fontSize: 12,
      lineHeight: 16,
      color: colors.textSecondary,
    },
    zonaHistorial: {
      marginTop: 14,
      padding: 12,
      borderRadius: radios.lg,
      backgroundColor: colors.surfaceLow,
      borderWidth: 1,
      borderColor: colors.border,
      gap: 10,
    },
    historialEncabezado: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    historialTitulo: {
      ...tipografia.labelCaps,
      color: colors.textSecondary,
    },
    historialTotal: {
      ...tipografia.bodySm,
      fontFamily: fonts.monoMedium,
      color: colors.exitoTexto,
    },
    historialReintentar: {
      ...tipografia.labelPill,
      color: colors.acento,
    },
    timelineLista: {
      gap: 0,
    },
    timelineFila: {
      flexDirection: 'row',
      alignItems: 'stretch',
      gap: 10,
    },
    timelineEje: {
      width: 12,
      alignItems: 'center',
    },
    timelinePunto: {
      width: 8,
      height: 8,
      borderRadius: 4,
      marginTop: 5,
      backgroundColor: colors.borderStrong,
    },
    timelinePuntoReciente: {
      backgroundColor: colors.exito,
    },
    timelineLinea: {
      width: 1.5,
      flex: 1,
      minHeight: 14,
      marginTop: 3,
      backgroundColor: colors.border,
    },
    timelineContenido: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    timelineContenidoEspacio: {
      paddingBottom: 10,
    },
    timelineFecha: {
      ...tipografia.bodyMd,
      color: colors.textSecondary,
    },
    timelineMonto: {
      ...tipografia.bodyMd,
      fontFamily: fonts.monoMedium,
      color: colors.text,
    },
    timelineMas: {
      ...tipografia.bodySm,
      color: colors.textSecondary,
      marginTop: 4,
    },
    cuerpoScroll: {
      flexGrow: 0,
      flexShrink: 1,
      marginHorizontal: -espacios.margen,
    },
    cuerpoContenido: {
      paddingHorizontal: espacios.margen,
      paddingBottom: 6,
    },
  });
