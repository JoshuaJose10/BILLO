import DateTimePicker from '@react-native-community/datetimepicker';

// Selector de fecha de Nuevo gasto y Nueva suscripción. En el teléfono usa el selector nativo;
// en web (SelectorFecha.web.js), un campo de fecha del navegador, porque el nativo no existe ahí.
export default function SelectorFecha(props) {
  return <DateTimePicker {...props} />;
}
