import { Modal } from './Modal'
import { MeasuresEditor } from './MeasuresEditor'

type Props = {
  isOpen: boolean
  onClose: () => void
  productId: number
  productName: string
  onChanged?: () => void
}

export function ProductMeasuresModal({
  isOpen,
  onClose,
  productId,
  productName,
  onChanged,
}: Props) {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Medidas — ${productName}`}
      size="lg"
    >
      <MeasuresEditor
        key={productId}
        productId={productId}
        productName={productName}
        onChanged={onChanged}
        showTitle={false}
      />
    </Modal>
  )
}
