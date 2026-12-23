import { createPortal } from 'react-dom';

/**
 * Renders modal overlays directly under document.body so they sit cleanly above
 * mobile topbars and are never clipped or offset by scrollable page containers.
 */
const ModalPortal = ({ children }) => {
    if (typeof document === 'undefined' || !document.body) {
        return children;
    }
    return createPortal(children, document.body);
};

export default ModalPortal;
