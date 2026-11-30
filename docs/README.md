# Brain Organoid Platform — Documentation & Visual Assets

All technical graphs, architecture diagrams, flowcharts, and prototype outputs are stored in JPEG format inside `docs/images/`.

## Visual Index

| File | Description |
|---|---|
| [01_roc_curve_train_vs_test.jpg](images/01_roc_curve_train_vs_test.jpg) | Pixel-level ROC Curve & AUC (%) comparing Train/Dev (`org06`, `org26`, `94.90%`) vs. Held-Out Test (`org41`, `91.75%`) on Zenodo `10301912` |
| [02_segmentation_accuracy_metrics.jpg](images/02_segmentation_accuracy_metrics.jpg) | Bar chart of ROC-AUC, Dice, IoU, Precision, and Recall (%) for Train/Dev vs. Held-Out Test |
| [03_bias_variance_and_error_analysis.jpg](images/03_bias_variance_and_error_analysis.jpg) | Per-sample Dice variance & Bias-Variance decomposition (Clean FOV vs. Uneven Illumination FOV) |
| [04_system_architecture_diagram.jpg](images/04_system_architecture_diagram.jpg) | Full System Architecture (Frontend, FastAPI, Orchestrator, 5 Core Engines, Supabase PostgreSQL, Gemini, ReportLab) |
| [05_end_to_end_pipeline_flowchart.jpg](images/05_end_to_end_pipeline_flowchart.jpg) | End-to-End Scientific Processing & Verification Flowchart |
| [06_prototype_pipeline_outputs.jpg](images/06_prototype_pipeline_outputs.jpg) | Live Prototype Outputs: 2-channel Fluorescence, Cellpose Mask, Yellow Overlay, and 3-Panel MEA Trace/Raster/Heatmap |
