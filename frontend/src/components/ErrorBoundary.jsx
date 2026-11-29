import React from 'react';
import Icon from './Icons.jsx';

// Zabezpieczenie przed „białym ekranem”: nieoczekiwany błąd w widoku pokazuje komunikat
// z przyciskiem odświeżenia zamiast pustej strony. Szczegóły trafiają do konsoli.
export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    console.error('Nieoczekiwany błąd aplikacji:', error, info?.componentStack);
  }

  render() {
    if (!this.state.hasError) return this.props.children;

    return <main className="fatal-error">
      <div className="empty-state" role="alert">
        <Icon name="info" size={36}/>
        <h3>Coś poszło nie tak</h3>
        <p>Odśwież stronę, aby kontynuować. Jeśli problem się powtarza, spróbuj ponownie za kilka minut.</p>
        <button className="primary-button" onClick={() => window.location.reload()}>
          Odśwież stronę
        </button>
      </div>
    </main>;
  }
}
