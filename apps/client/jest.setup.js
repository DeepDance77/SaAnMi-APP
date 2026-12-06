/* global jest */
// Tastatur-Bibliothek hat native Teile – in Tests die mitgelieferte Attrappe verwenden
jest.mock('react-native-keyboard-controller', () => require('react-native-keyboard-controller/jest'));
