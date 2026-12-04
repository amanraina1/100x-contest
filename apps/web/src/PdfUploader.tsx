import React, { useState, useRef } from 'react';
import './index.css';

interface UploadStatus {
  type: 'success' | 'error';
  message: string;
}

interface FieldErrors {
  file?: boolean;
  category?: boolean;
}

type DocumentType = '' | 'invoice' | 'lease' | 'market_report';

export const PdfUploader: React.FC = () => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [documentType, setDocumentType] = useState<DocumentType>('');
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [status, setStatus] = useState<UploadStatus | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileSelect = (file: File | undefined) => {
    if (!file) return;

    if (file.type !== 'application/pdf') {
      setStatus({ type: 'error', message: 'Please select a valid PDF file.' });
      setErrors((prev) => ({ ...prev, file: true }));
      setSelectedFile(null);
      return;
    }

    setSelectedFile(file);
    setErrors((prev) => ({ ...prev, file: false }));
    setStatus(null);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    handleFileSelect(e.target.files?.[0]);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    handleFileSelect(e.dataTransfer.files?.[0]);
  };

  const handleCategoryChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const value = e.target.value as DocumentType;
    setDocumentType(value);
    if (value) {
      setErrors((prev) => ({ ...prev, category: false }));
      setStatus(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    const newErrors: FieldErrors = {
      file: !selectedFile,
      category: !documentType,
    };

    if (newErrors.file || newErrors.category) {
      setErrors(newErrors);
      setStatus({
        type: 'error',
        message: 'Both a PDF file and a document category are required.',
      });
      return;
    }

    const formData = new FormData();
    formData.append('pdfFile', selectedFile!);
    formData.append('documentType', documentType);

    setIsUploading(true);
    setStatus(null);

    try {
      const response = await fetch('http://localhost:3000/upload', {
        method: 'POST',
        body: formData,
      });

      const resultText = await response.text();

      if (response.ok) {
        setStatus({ type: 'success', message: resultText });
        setSelectedFile(null);
        setDocumentType('');
        setErrors({});
        if (fileInputRef.current) fileInputRef.current.value = '';
      } else {
        setStatus({ type: 'error', message: resultText });
      }
    } catch {
      setStatus({ type: 'error', message: 'Network error. Is the server running?' });
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="upload-container">
      <div className="upload-card">
        <h2>Upload PDF</h2>
        <form onSubmit={handleSubmit} noValidate>
          <div className="field-group">
            <label className="field-label">
              PDF Document <span className="required-star">*</span>
            </label>
            <div
              className={`drop-zone ${isDragging ? 'dragover' : ''} ${
                errors.file ? 'input-error' : ''
              }`}
              onClick={() => fileInputRef.current?.click()}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
            >
              <p>
                Drag & drop your PDF here, or <strong>click to browse</strong>
              </p>
              {selectedFile && (
                <div className="file-name">Selected: {selectedFile.name}</div>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf"
                onChange={handleInputChange}
                required
              />
            </div>
          </div>

          <div className="field-group">
            <label htmlFor="docType" className="field-label">
              Document Category <span className="required-star">*</span>
            </label>
            <div className="select-wrapper">
              <select
                id="docType"
                value={documentType}
                onChange={handleCategoryChange}
                className={`${documentType === '' ? 'placeholder-selected' : ''} ${
                  errors.category ? 'input-error' : ''
                }`}
                required
              >
                <option value="" disabled>
                  Select a category...
                </option>
                <option value="invoice">Invoice</option>
                <option value="lease">Lease Agreement</option>
                <option value="market_report">Market Report</option>
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={!selectedFile || !documentType || isUploading}
          >
            {isUploading ? 'Uploading...' : 'Upload PDF'}
          </button>
        </form>

        {status && (
          <div className={`status ${status.type}`}>{status.message}</div>
        )}
      </div>
    </div>
  );
};