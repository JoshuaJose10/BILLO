import { MaterialCommunityIcons } from '@expo/vector-icons';
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Alert,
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
import BotonMicrofono from '../components/BotonMicrofono';
import ChipCategoria from '../components/ChipCategoria';
import ChipSelector from '../components/ChipSelector';
import EstadoPantalla from '../components/EstadoPantalla';
import EnlaceAuth from '../components/EnlaceAuth';
import EscuchaVoz from '../components/EscuchaVoz';
import HojaInferior from '../components/HojaInferior';
import MontoGrande from '../components/MontoGrande';
import PanelHoja from '../components/PanelHoja';
import SelectorSegmentado from '../components/SelectorSegmentado';
import TecladoNumerico from '../components/TecladoNumerico';
import { useAvisos } from '../context/AvisosContext';
import { useCategorias, useReintentarCategoriasAlEnfocar } from '../context/CategoriasContext';
import { useDivisasService } from '../services/divisas';
import { METODO_PAGO_DEFECTO, METODOS_PAGO, NOTA_MAX, useGastosService } from '../services/gastos';
import { useIngresosService } from '../services/ingresos';
import { useDictado } from '../services/reconocimientoVoz';
import { useTarjetasService } from '../services/tarjetas';
import { useActualizarWidget } from '../widget/useActualizarWidget';
import { useEstilos, useTema } from '../theme/TemaContext';
import { fonts } from '../theme/fonts';
import { contenidoAviso } from '../utils/avisos';
import { TEXTO_ESTADO_CATEGORIAS } from '../utils/categorias';
import { MONEDAS_DISPONIBLES, prepararDatosGasto } from '../utils/divisas';
import { mensajeError } from '../utils/errores';
import { vistaLista } from '../utils/estadoCarga';
import { fechaLocalISO, parsearFechaLocal } from '../utils/fechas';
import { fechaRelativa, formatearMonto, LOCALE, resumirTexto } from '../utils/formato';
import {
  DESCRIPCION_MAX,
  FUENTES,
  normalizarFrecuencia,
  OPCIONES_FRECUENCIA,
  prepararRecurrenciaIngreso,
} from '../utils/ingresos';
import { aplicarTecla, montoDesdeTexto, textoDesdeMonto } from '../utils/monto';
import { resolverMonedaInicialGasto } from '../utils/preferencias';
import { etiquetaTarjeta, etiquetaTipoTarjeta } from '../utils/tarjetas';
import { avisoDictado, interpretarDictado, mensajeFalloVoz, notaDictada } from '../utils/voz';

// Hoja inferior sobre Inicio y las tabs (ruta NuevoGasto con presentation: 'transparentModal').
// El alto lo da el contenido (~65% de la pantalla en un iPhone de 6.1").
// Con `route.params.gasto` (al tocar un movimiento) edita ese gasto: llega completo porque no
// existe GET /gastos/:id. Sin él registra uno nuevo.
// Ingresos (HU-82): el selector «Gasto | Ingreso» cambia la hoja de modo; `{ tipo: 'ingreso' }`
// la abre directo en Ingreso y `{ ingreso }` edita ese ingreso. En Ingreso las categorías se
// cambian por fuentes y se ocultan moneda (los ingresos son en MXN) y método de pago.
// Desde el abanico del + (HU-92), en Gasto: `{ categoriaId }` abre con esa categoría elegida (el
// teclado del monto ya está a la vista) y `{ iniciarVoz: true }` abre dictando. Si lo dictado
// suena a la otra pestaña (HU-94) cambia a ella con «Deshacer».
export default function NuevoGastoScreen({ navigation, route }) {
  const gastoEditado = route.params?.gasto;
  const ingresoEditado = route.params?.ingreso;
  const editando = !!(gastoEditado || ingresoEditado);
  const [tipo, setTipo] = useState(
    ingresoEditado || route.params?.tipo === 'ingreso' ? 'ingreso' : 'gasto',
  );
  const esIngreso = tipo === 'ingreso';
  const nombreTipo = esIngreso ? 'ingreso' : 'gasto';
  const { crearGasto, actualizarGasto, eliminarGasto } = useGastosService();
  const { crearIngreso, actualizarIngreso, eliminarIngreso } = useIngresosService();
  const { listarTarjetas } = useTarjetasService();
  const actualizarWidgetResumen = useActualizarWidget();
  const {
    categorias,
    estado: estadoCategorias,
    recargar: reintentarCategorias,
    nombrePorId,
  } = useCategorias();
  const vistaCategorias = vistaLista(estadoCategorias, categorias);
  // Si la primera carga falló (backend apagado, recién iniciada la sesión), se reintenta al enfocar.
  useReintentarCategoriasAlEnfocar();
  const { mostrarAviso } = useAvisos();
  const { colors, esOscuro, monedaPreferida } = useTema();
  const styles = useEstilos(crearEstilos);

  const { obtenerTipoCambio } = useDivisasService();

  const [moneda, setMoneda] = useState(() =>
    resolverMonedaInicialGasto(gastoEditado, monedaPreferida),
  );
  const [tipoCambio, setTipoCambio] = useState(() => gastoEditado?.tipo_cambio ?? null);
  const [cargandoTipoCambio, setCargandoTipoCambio] = useState(
    () => !editando && resolverMonedaInicialGasto(gastoEditado, monedaPreferida) !== 'MXN',
  );
  const [avisoTipoCambio, setAvisoTipoCambio] = useState('');

  // Si Nuevo gasto abre con una moneda preferida extranjera (HU-87), se consulta su tipo de cambio.
  useEffect(() => {
    if (editando || moneda === 'MXN' || tipoCambio != null) return undefined;
    let activo = true;
    obtenerTipoCambio(moneda)
      .then((resp) => {
        if (!activo) return;
        setTipoCambio(Number(Number(resp.tipo_cambio).toFixed(6)));
        setCargandoTipoCambio(false);
      })
      .catch(() => {
        if (!activo) return;
        setCargandoTipoCambio(false);
        setTipoCambio(null);
        setAvisoTipoCambio(
          'Tipo de cambio no disponible en este momento. Puedes continuar capturando en MXN.',
        );
      });
    return () => {
      activo = false;
    };
  }, [editando, moneda, tipoCambio, obtenerTipoCambio]);

  // Al editar se precargan los datos del gasto; si tiene moneda extranjera, se usa su monto_original.
  const [texto, setTexto] = useState(() => {
    if (ingresoEditado) return textoDesdeMonto(ingresoEditado.monto);
    if (!gastoEditado) return '';
    const valor =
      gastoEditado.moneda && gastoEditado.moneda !== 'MXN' && gastoEditado.monto_original != null
        ? gastoEditado.monto_original
        : gastoEditado.monto;
    return textoDesdeMonto(valor);
  });
  const [categoriaId, setCategoriaId] = useState(
    gastoEditado?.categoria_id ?? route.params?.categoriaId ?? null,
  );
  const [metodo, setMetodo] = useState(gastoEditado?.metodo_pago || METODO_PAGO_DEFECTO);
  const [tarjetaId, setTarjetaId] = useState(gastoEditado?.tarjeta_id ?? null);
  const [tarjetas, setTarjetas] = useState([]);
  const [estadoTarjetas, setEstadoTarjetas] = useState('cargando');
  const [errorTarjetas, setErrorTarjetas] = useState(null);
  const [intentoTarjetas, setIntentoTarjetas] = useState(0);
  const [fuente, setFuente] = useState(ingresoEditado?.fuente ?? null);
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
  const [fecha, setFecha] = useState(() =>
    editando ? parsearFechaLocal((gastoEditado || ingresoEditado).fecha) : new Date(),
  );
  // En Ingreso es la `descripcion`.
  const [nota, setNota] = useState(gastoEditado?.nota ?? ingresoEditado?.descripcion ?? '');
  // Ingreso recurrente (contrato v1.10): null = único; al editar, la del ingreso.
  const [frecuencia, setFrecuencia] = useState(() =>
    normalizarFrecuencia(ingresoEditado?.frecuencia),
  );
  const recurrenciaIngreso = prepararRecurrenciaIngreso(
    { fecha: fechaLocalISO(fecha), frecuencia },
    ingresoEditado,
  );
  const [panel, setPanel] = useState(null); // 'metodo' | 'fecha' | 'nota' | 'moneda'
  // Aviso del dictado por voz (permiso negado, monto no entendido…); la captura manual sigue.
  const [avisoVoz, setAvisoVoz] = useState(null);
  // El dictado cambió de pestaña (HU-94): { desde, transcripcion } para «Deshacer».
  const [cambioVoz, setCambioVoz] = useState(null);
  // La nota/descripción vino del dictado: un dictado nuevo la reemplaza; a mano, no.
  const notaDelDictado = useRef(false);
  const [errores, setErrores] = useState({});
  const [errorApi, setErrorApi] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [eliminando, setEliminando] = useState(false);
  // Guardar y eliminar comparten `enviando`: mientras uno corre, el otro no responde.
  const ocupado = guardando || eliminando;
  const enviando = useRef(false);
  const hojaRef = useRef(null);
  // Aviso de presupuesto (HU-35) que se muestra al terminar de cerrarse la hoja, justo antes de
  // goBack: mientras la hoja está abierta el modal nativo taparía el aviso.
  const avisoPendiente = useRef(null);

  // Las categorías vienen de la caché de la sesión (CategoriasProvider); si fallaron, la fila
  // ofrece Reintentar. Si la categoría del gasto editado ya no existe, queda sin elegir y la
  // validación la pide.
  const categoriaElegida =
    estadoCategorias === 'listo' && !categorias.some((c) => c.id === categoriaId)
      ? null
      : categoriaId;

  const alPulsarTecla = (tecla) => {
    setTexto((actual) => aplicarTecla(actual, tecla));
    if (errores.monto) setErrores((e) => ({ ...e, monto: undefined }));
    if (errorApi) setErrorApi('');
    if (avisoVoz) setAvisoVoz(null);
    if (cambioVoz) setCambioVoz(null);
  };

  const elegirCategoria = (id) => {
    setCategoriaId(id);
    if (errores.categoria) setErrores((e) => ({ ...e, categoria: undefined }));
    if (errorApi) setErrorApi('');
  };

  // `errores.categoria` también es el de la fuente: ocupan el mismo lugar en la hoja.
  const elegirFuente = (nombre) => {
    setFuente(nombre);
    if (errores.categoria) setErrores((e) => ({ ...e, categoria: undefined }));
    if (errorApi) setErrorApi('');
  };

  // El monto, la fecha y la nota se conservan al cambiar de modo.
  const ponerTipo = (nuevo) => {
    setTipo(nuevo);
    setErrores({});
    setErrorApi('');
    setAvisoVoz(null);
    setCambioVoz(null);
    setPanel(null);
  };

  // Dictado (HU-57, RF12; ingresos HU-94): llena lo que entendió y el usuario revisa y toca
  // Confirmar; nunca guarda solo. Si suena a la otra pestaña, cambia a ella (Deshacer la regresa
  // con `cambiar` false). Lo que no entendió se queda como estaba.
  const aplicarDictado = (transcripcion, modo, cambiar = true) => {
    const resultado = interpretarDictado(
      transcripcion,
      modo,
      categorias.map((c) => c.nombre),
      cambiar,
    );
    const ingreso = resultado.modo === 'ingreso';
    if (resultado.modo !== tipo) ponerTipo(resultado.modo);
    const categoria =
      !ingreso && resultado.categoria
        ? (categorias.find((c) => c.nombre === resultado.categoria) ?? null)
        : null;
    if (resultado.monto != null) {
      setTexto(textoDesdeMonto(resultado.monto));
      if (errores.monto) setErrores((e) => ({ ...e, monto: undefined }));
    }
    if (ingreso && resultado.fuente) elegirFuente(resultado.fuente);
    if (categoria) elegirCategoria(categoria.id);
    const nuevaNota = notaDictada(
      nota,
      ingreso ? resultado.descripcion : resultado.nota,
      notaDelDictado.current,
    );
    if (nuevaNota != null) {
      setNota(nuevaNota);
      notaDelDictado.current = nuevaNota !== '';
    }
    setErrorApi('');
    setCambioVoz(resultado.cambio ? { desde: modo, transcripcion } : null);

    const elegido = ingreso ? resultado.fuente : categoria?.nombre;
    const campo = ingreso ? 'la fuente' : 'la categoría';
    const aviso = avisoDictado(
      transcripcion,
      { monto: resultado.monto, categoria: elegido },
      campo,
    );
    setAvisoVoz(aviso);
    Haptics.notificationAsync(
      aviso ? Haptics.NotificationFeedbackType.Warning : Haptics.NotificationFeedbackType.Success,
    ).catch(() => {});
    const entendido = [
      resultado.cambio ? `Lo cambié a ${ingreso ? 'Ingreso' : 'Gasto'}` : null,
      resultado.monto != null ? `Monto ${formatearMonto(resultado.monto)}` : null,
      elegido ? `${ingreso ? 'fuente' : 'categoría'} ${elegido}` : null,
    ].filter(Boolean);
    AccessibilityInfo.announceForAccessibility(
      [entendido.join(', '), aviso ?? `Revisa y confirma el ${resultado.modo}.`]
        .filter(Boolean)
        .join('. '),
    );
  };

  const alTerminarDictado = (transcripcion) => aplicarDictado(transcripcion, tipo);
  const deshacerCambio = () => aplicarDictado(cambioVoz.transcripcion, cambioVoz.desde, false);

  const alFallarDictado = (codigo) => {
    const aviso = mensajeFalloVoz(codigo);
    setAvisoVoz(aviso);
    if (!aviso) return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    AccessibilityInfo.announceForAccessibility(aviso);
  };

  const dictado = useDictado({
    onTerminado: alTerminarDictado,
    onFallo: alFallarDictado,
    // Puede cambiar de pestaña: se sugieren categorías y fuentes.
    frases: [...categorias.map((c) => c.nombre), ...FUENTES.map((f) => f.nombre)],
  });
  const dictando = dictado.estado !== 'inactivo';

  // Una sola vez al abrir; sin el módulo de voz (Expo Go) empezar() no hace nada.
  const vozAlAbrir = useRef(!editando && route.params?.iniciarVoz === true);
  const { empezar: empezarDictado } = dictado;
  useEffect(() => {
    if (!vozAlAbrir.current) return;
    vozAlAbrir.current = false;
    empezarDictado();
  }, [empezarDictado]);

  const cambiarTipo = (nuevo) => {
    if (enviando.current || dictando) return;
    ponerTipo(nuevo);
  };

  const dictar = () => {
    setAvisoVoz(null);
    setCambioVoz(null);
    setPanel(null);
    dictado.empezar();
  };

  const abrirFecha = () => {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: fecha,
        mode: 'date',
        maximumDate: new Date(),
        onValueChange: (_evento, nueva) => setFecha(nueva),
      });
    } else {
      setPanel('fecha');
    }
  };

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
      setTipoCambio(resp.tipo_cambio);
      setCargandoTipoCambio(false);
    } catch {
      setCargandoTipoCambio(false);
      setTipoCambio(null);
      setMoneda('MXN');
      setAvisoTipoCambio(
        'Tipo de cambio no disponible en este momento. Puedes continuar capturando en MXN.',
      );
    }
  };

  const confirmar = async () => {
    if (enviando.current || dictando) return;

    const montoNum = montoDesdeTexto(texto);
    const nuevos = {};
    if (!(montoNum > 0)) nuevos.monto = 'Ingresa un monto mayor a $0';
    if (esIngreso && !fuente) nuevos.categoria = 'Elige una fuente';
    if (!esIngreso && !categoriaElegida) nuevos.categoria = 'Elige una categoría';
    if (!esIngreso && moneda !== 'MXN' && !tipoCambio) {
      nuevos.monto = 'Esperando tipo de cambio o cambia a MXN';
    }
    setErrores(nuevos);
    setErrorApi('');
    if (nuevos.monto || nuevos.categoria) return;

    enviando.current = true;
    setGuardando(true);
    try {
      if (esIngreso) {
        const datos = {
          monto: montoNum,
          fecha: fechaLocalISO(fecha),
          descripcion: nota.trim() || null,
          fuente,
          ...recurrenciaIngreso,
        };
        await (editando ? actualizarIngreso(ingresoEditado.id, datos) : crearIngreso(datos));
        actualizarWidgetResumen();
      } else {
        const datos = prepararDatosGasto({
          montoOriginal: montoNum,
          moneda,
          tipoCambio,
          categoriaId: categoriaElegida,
          fecha: fechaLocalISO(fecha),
          metodoPago: metodo,
          tarjetaId,
          nota,
        });
        const { alerta } = editando
          ? await actualizarGasto(gastoEditado.id, datos)
          : await crearGasto(datos);
        // Con alerta, el nombre sale de la caché de categorías; sin alerta, nada.
        const contenido = contenidoAviso(alerta, nombrePorId(alerta?.categoria_id));
        avisoPendiente.current = contenido ? { ...contenido, mes: datos.fecha.slice(0, 7) } : null;
        actualizarWidgetResumen(); // HU-58: sin esperar
      }
      enviando.current = false;
      hojaRef.current?.cerrar();
    } catch (error) {
      enviando.current = false;
      setGuardando(false);
      setErrorApi(mensajeErrorMovimiento(error));
    }
  };

  const eliminar = async () => {
    if (enviando.current) return;
    enviando.current = true;
    setEliminando(true);
    setErrorApi('');
    try {
      if (esIngreso) {
        await eliminarIngreso(ingresoEditado.id);
        actualizarWidgetResumen();
      } else {
        await eliminarGasto(gastoEditado.id);
        actualizarWidgetResumen(); // HU-58: sin esperar
      }
      enviando.current = false;
      hojaRef.current?.cerrar();
    } catch (error) {
      enviando.current = false;
      setEliminando(false);
      setErrorApi(mensajeErrorMovimiento(error));
    }
  };

  // Cancelar no hace nada; Eliminar borra el gasto (o el ingreso) y cierra la hoja.
  const confirmarEliminar = () => {
    if (enviando.current) return;
    Alert.alert(`¿Eliminar ${nombreTipo}?`, 'Esta acción no se puede deshacer.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Eliminar', style: 'destructive', onPress: eliminar },
    ]);
  };

  // Los ingresos no tienen moneda en la API: siempre MXN.
  const monedaCaptura = esIngreso ? 'MXN' : moneda;
  const notaMax = esIngreso ? DESCRIPCION_MAX : NOTA_MAX;
  const metodoActual = METODOS_PAGO.find((m) => m.valor === metodo) || METODOS_PAGO[0];
  const tarjetaElegida = tarjetas.find((t) => t.id === tarjetaId) ?? null;
  const fechaTexto = fechaRelativa(fechaLocalISO(fecha));
  const montoIngresado = montoDesdeTexto(texto);
  const equivalenteMxn =
    moneda !== 'MXN' && tipoCambio && montoIngresado > 0
      ? Number((montoIngresado * tipoCambio).toFixed(2))
      : null;

  return (
    <HojaInferior
      ref={hojaRef}
      titulo={`${editando ? 'Editar' : 'Nuevo'} ${nombreTipo}`}
      etiquetaFondo={`Cerrar ${editando ? 'editar' : 'nuevo'} ${nombreTipo}`}
      onCerrada={() => {
        if (avisoPendiente.current) mostrarAviso(avisoPendiente.current);
        avisoPendiente.current = null;
        navigation.goBack();
      }}
      bloqueada={ocupado}
    >
      <ScrollView
        style={styles.cuerpoScroll}
        contentContainerStyle={styles.cuerpoContenido}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        bounces={false}
      >
        {/* Al editar no se cambia de tipo: un gasto no se convierte en ingreso. */}
        {editando ? null : (
          <SelectorSegmentado
            opciones={TIPOS}
            valor={tipo}
            onCambiar={cambiarTipo}
            accessibilityLabel="Tipo de movimiento"
            style={styles.selectorTipo}
          />
        )}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.filaScroll}
          contentContainerStyle={styles.filaChips}
        >
          {esIngreso ? null : (
            <>
              <ChipSelector
                icono="cash-multiple"
                etiqueta={moneda}
                chevron
                onPress={() => setPanel('moneda')}
                accessibilityLabel={`Moneda: ${moneda}`}
              />
              <ChipSelector
                icono={metodoActual.icono}
                etiqueta={metodoActual.etiqueta}
                chevron
                onPress={() => setPanel('metodo')}
                accessibilityLabel={`Método de pago: ${metodoActual.etiqueta}`}
              />
              {metodo === 'tarjeta' ? (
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
              ) : null}
            </>
          )}
          <ChipSelector
            icono="calendar-blank-outline"
            etiqueta={fechaTexto}
            chevron
            onPress={abrirFecha}
            accessibilityLabel={`Fecha: ${fechaTexto}`}
          />
          <ChipSelector
            icono="note-edit-outline"
            etiqueta={nota.trim() ? resumirTexto(nota) : 'Nota'}
            onPress={() => setPanel('nota')}
          />
        </ScrollView>

        <View style={styles.zonaMonto}>
          <MontoGrande
            texto={texto}
            error={!!errores.monto}
            etiqueta={monedaCaptura === 'MXN' ? 'Importe' : `Importe en ${monedaCaptura}`}
            moneda={monedaCaptura}
          />
          {esIngreso ? null : cargandoTipoCambio ? (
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
        </View>
        {avisoTipoCambio && !esIngreso ? (
          <View style={styles.avisoTipoCambioContenedor}>
            <MaterialCommunityIcons name="information-outline" size={16} color={colors.alerta} />
            <Text style={styles.avisoTipoCambioTexto}>{avisoTipoCambio}</Text>
          </View>
        ) : null}
        {errores.monto ? <Text style={styles.errorCampo}>{errores.monto}</Text> : null}

        <View style={styles.zonaCategorias}>
          {esIngreso ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.filaScroll}
              contentContainerStyle={styles.filaCategorias}
            >
              {FUENTES.map((f) => (
                <ChipCategoria
                  key={f.nombre}
                  nombre={f.nombre}
                  icono={f.icono}
                  exito
                  seleccionado={f.nombre === fuente}
                  error={!!errores.categoria}
                  onPress={() => elegirFuente(f.nombre)}
                />
              ))}
            </ScrollView>
          ) : vistaCategorias !== 'lista' ? (
            <EstadoPantalla
              estado={vistaCategorias}
              titulo={TEXTO_ESTADO_CATEGORIAS[vistaCategorias]}
              onReintentar={reintentarCategorias}
              compacta
            />
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.filaScroll}
              contentContainerStyle={styles.filaCategorias}
            >
              {categorias.map((c) => (
                <ChipCategoria
                  key={c.id}
                  nombre={c.nombre}
                  seleccionado={c.id === categoriaElegida}
                  error={!!errores.categoria}
                  onPress={() => elegirCategoria(c.id)}
                />
              ))}
            </ScrollView>
          )}
        </View>
        {errores.categoria ? <Text style={styles.errorCampo}>{errores.categoria}</Text> : null}

        {esIngreso ? (
          <View style={styles.filaRepetir}>
            <Text style={styles.textoRepetir}>Repetir</Text>
            <SelectorSegmentado
              opciones={OPCIONES_FRECUENCIA}
              valor={frecuencia}
              onCambiar={setFrecuencia}
              accessibilityLabel="Repetir ingreso"
            />
            {recurrenciaIngreso.proximo_ingreso ? (
              <Text style={styles.textoRepetir}>
                Próximo: {fechaRelativa(recurrenciaIngreso.proximo_ingreso)}
              </Text>
            ) : null}
          </View>
        ) : null}

        <View style={styles.zonaTeclado}>
          {dictando ? (
            <EscuchaVoz
              estado={dictado.estado}
              transcripcion={dictado.transcripcion}
              onDetener={dictado.detener}
            />
          ) : (
            <TecladoNumerico onTecla={alPulsarTecla} disabled={ocupado} />
          )}
        </View>

        {avisoVoz || cambioVoz ? (
          <View style={styles.avisoVoz} accessibilityRole="alert">
            <MaterialCommunityIcons
              name={cambioVoz ? 'swap-horizontal' : 'microphone-off'}
              size={16}
              color={colors.textSecondary}
            />
            {cambioVoz ? (
              <EnlaceAuth
                pregunta={[avisoVoz, `Lo cambié a ${esIngreso ? 'Ingreso' : 'Gasto'} ·`]
                  .filter(Boolean)
                  .join(' ')}
                accion="Deshacer"
                onPress={deshacerCambio}
                style={styles.avisoVozTexto}
              />
            ) : (
              <Text style={styles.avisoVozTexto}>{avisoVoz}</Text>
            )}
          </View>
        ) : null}
        {errorApi ? <Text style={styles.errorApi}>{errorApi}</Text> : null}
        <View style={styles.filaConfirmar}>
          {/* Sin el módulo nativo (Expo Go) no hay micrófono: solo la captura manual. */}
          {dictado.disponible && !dictando ? (
            <BotonMicrofono onPress={dictar} disabled={ocupado} />
          ) : null}
          <View style={styles.confirmar}>
            <Boton
              titulo={editando ? 'Guardar cambios' : `Confirmar ${nombreTipo}`}
              icono={editando ? 'check' : 'arrow-right'}
              onPress={confirmar}
              cargando={guardando}
              disabled={eliminando || dictando}
              compacto
            />
          </View>
        </View>
        {editando ? (
          <View style={styles.zonaEliminar}>
            <Boton
              titulo={`Eliminar ${nombreTipo}`}
              icono="trash-can-outline"
              onPress={confirmarEliminar}
              cargando={eliminando}
              disabled={guardando}
              destructivo
            />
          </View>
        ) : null}
      </ScrollView>

      {panel === 'metodo' ? (
        <PanelHoja titulo="Método de pago" onCerrar={() => setPanel(null)}>
          {METODOS_PAGO.map((m) => (
            <Pressable
              key={m.valor}
              onPress={() => {
                setMetodo(m.valor);
                if (m.valor !== 'tarjeta') setTarjetaId(null);
                setPanel(null);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: m.valor === metodo }}
              style={({ pressed }) => [styles.opcion, pressed ? styles.opcionPresionada : null]}
            >
              <MaterialCommunityIcons name={m.icono} size={22} color={colors.text} />
              <Text style={styles.opcionTexto}>{m.etiqueta}</Text>
              {m.valor === metodo ? (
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
              accessibilityState={{ selected: t.id === tarjetaElegida?.id }}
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
              {t.id === tarjetaElegida?.id ? (
                <MaterialCommunityIcons name="check" size={22} color={colors.text} />
              ) : null}
            </Pressable>
          ))}
        </PanelHoja>
      ) : null}

      {panel === 'fecha' ? (
        <PanelHoja titulo={`Fecha del ${nombreTipo}`} onCerrar={() => setPanel(null)}>
          <SelectorFecha
            value={fecha}
            mode="date"
            display="inline"
            themeVariant={esOscuro ? 'dark' : 'light'}
            accentColor={colors.text}
            maximumDate={new Date()}
            locale={LOCALE}
            onValueChange={(_evento, nueva) => {
              setFecha(nueva);
              setPanel(null);
            }}
          />
        </PanelHoja>
      ) : null}

      {panel === 'nota' ? (
        <PanelHoja titulo="Nota" onCerrar={() => setPanel(null)}>
          <TextInput
            value={nota}
            onChangeText={(t) => {
              notaDelDictado.current = false;
              setNota(t);
            }}
            placeholder={esIngreso ? 'Ej. Quincena' : 'Ej. Tacos con amigos'}
            placeholderTextColor={colors.textSecondary}
            cursorColor={colors.acento}
            selectionColor={colors.acento}
            keyboardAppearance={esOscuro ? 'dark' : 'light'}
            maxLength={notaMax}
            autoFocus
            returnKeyType="done"
            onSubmitEditing={() => setPanel(null)}
            style={styles.inputNota}
          />
          <Text style={styles.contador}>
            {nota.length}/{notaMax}
          </Text>
          <Boton titulo="Listo" onPress={() => setPanel(null)} />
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
    </HojaInferior>
  );
}

const TIPOS = [
  { valor: 'gasto', etiqueta: 'Gasto' },
  { valor: 'ingreso', etiqueta: 'Ingreso' },
];

// El gasto o ingreso que se edita ya no existe (otro dispositivo lo borró): al cerrar la hoja,
// Inicio y Movimientos recargan la lista con useFocusEffect.
const NO_EXISTE = {
  GASTO_NO_ENCONTRADO: 'Este gasto ya no existe. Cierra para actualizar la lista.',
  INGRESO_NO_ENCONTRADO: 'Este ingreso ya no existe. Cierra para actualizar la lista.',
};
const mensajeErrorMovimiento = (error) =>
  NO_EXISTE[error?.code] ?? mensajeError(error?.code, error?.message);

const crearEstilos = (colors) =>
  StyleSheet.create({
    // «Gasto | Ingreso» arriba de los chips (Stitch 08-nuevo-gasto)
    selectorTipo: {
      marginTop: 4,
    },
    // Filas con scroll horizontal hasta el borde de la hoja (px-5)
    filaScroll: {
      marginHorizontal: -20,
      flexGrow: 0,
      marginTop: 10,
    },
    // Chips de método/fecha/nota: gap-2
    filaChips: {
      gap: 8,
      paddingHorizontal: 20,
    },
    // Chips de categoría: gap-1.5 py-0.5
    filaCategorias: {
      gap: 6,
      paddingHorizontal: 20,
      paddingVertical: 2,
    },
    // my-2
    zonaMonto: {
      marginTop: 8,
      marginBottom: 8,
    },
    // mb-2
    zonaCategorias: {
      minHeight: 32,
      justifyContent: 'center',
      marginBottom: 8,
    },
    errorCampo: {
      fontFamily: fonts.sans,
      color: colors.alertaTexto,
      fontSize: 12,
      lineHeight: 16,
      marginTop: -4,
      marginBottom: 8,
    },
    // «Repetir» (solo Ingreso) arriba del teclado y el botón
    filaRepetir: {
      marginBottom: 10,
      gap: 6,
    },
    textoRepetir: {
      fontFamily: fonts.sansMedium,
      fontSize: 12,
      lineHeight: 16,
      color: colors.textSecondary,
    },
    // gap-2.5 entre teclado y botón
    zonaTeclado: {
      marginBottom: 10,
    },
    // Micrófono a la izquierda de Confirmar (gap-2)
    filaConfirmar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    confirmar: {
      flex: 1,
    },
    avisoVoz: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginBottom: 10,
      paddingHorizontal: 4,
    },
    // También para el enlace «¿Es un ingreso?» (EnlaceAuth centra y separa por defecto).
    avisoVozTexto: {
      flex: 1,
      textAlign: 'left',
      marginTop: 0,
      fontFamily: fonts.sans,
      fontSize: 13,
      lineHeight: 18,
      color: colors.textVariant,
    },
    // Debajo del botón principal
    zonaEliminar: {
      marginTop: 10,
    },
    errorApi: {
      fontFamily: fonts.sans,
      color: colors.alertaTexto,
      fontSize: 14,
      textAlign: 'center',
      marginBottom: 10,
    },
    opcion: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      paddingVertical: 12,
      paddingHorizontal: 8,
      borderRadius: 12,
    },
    opcionPresionada: {
      backgroundColor: colors.border,
    },
    opcionTexto: {
      fontFamily: fonts.sans,
      flex: 1,
      color: colors.text,
      fontSize: 16,
    },
    opcionTitulo: {
      fontFamily: fonts.sansSemiBold,
      color: colors.text,
      fontSize: 15,
      lineHeight: 20,
    },
    inputNota: {
      fontFamily: fonts.sans,
      height: 48,
      paddingHorizontal: 14,
      borderRadius: 14,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      color: colors.text,
      fontSize: 16,
    },
    contador: {
      fontFamily: fonts.sans,
      color: colors.textSecondary,
      fontSize: 12,
      textAlign: 'right',
      marginTop: 6,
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
      borderRadius: 10,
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
      borderRadius: 16,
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
    cuerpoScroll: {
      flexGrow: 0,
      flexShrink: 1,
      marginHorizontal: -20,
    },
    cuerpoContenido: {
      paddingHorizontal: 20,
      paddingBottom: 6,
    },
  });
